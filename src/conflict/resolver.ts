import path from "node:path";
import { constants } from "node:fs";
import { copyFile, mkdir, readFile, rename, rm, chmod, stat, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { checkedDestination, installNew, sha256, statIfPresent, validateFileSet } from "../paths.js";
import type { ConflictPolicy, ResolveOptions } from "../types.js";
import { unifiedDiff } from "./diff.js";

type Action = "new" | "unchanged" | "overwrite" | "skip" | "backup" | "conflict";
interface Item { name: string; source: string; dest: string; existing: string; action: Action; previous?: string }
interface FileOptions extends ResolveOptions {
  previousNames?: ReadonlyMap<string, string>;
  hiddenBackups?: boolean;
}

export async function resolveFiles(staging: string, target: string, names: string[], options: FileOptions = {}) {
  validateFileSet(names);
  let policy: ConflictPolicy = options.policy ?? "ask";
  if (!["ask","overwrite","skip","backup"].includes(policy)) throw new Error("Invalid conflict policy");
  const items: Item[] = [];
  for (const name of names) {
    const source = await checkedDestination(staging, name);
    const incoming = sha256(await readFile(source));
    const dest = await checkedDestination(target, name);
    const existing = await checkedDestination(target, options.previousNames?.get(name) ?? name);
    const previous = await statIfPresent(existing) ? sha256(await readFile(existing)) : undefined;
    const action = previous === undefined ? "new" : previous === incoming && existing === dest ? "unchanged" : "conflict";
    items.push({ name, source, dest, existing, previous, action });
  }

  // 先收集全部决策。退出、输入关闭或非交互冲突均发生在任何目标写入之前。
  let terminal: ReturnType<typeof createInterface> | undefined;
  try {
    for (const item of items) {
      if (item.action !== "conflict") continue;
      if (policy !== "ask") { item.action = policy; continue; }
      if (options.dryRun) continue;
      if (!options.promptAdapter && !(options.isInteractive ?? (process.stdin.isTTY && process.stderr.isTTY))) {
        throw new Error("Conflicts require --conflict overwrite|skip|backup or -y in a non-interactive terminal");
      }
      if (!options.promptAdapter && !terminal) terminal = createInterface({ input: process.stdin, output: process.stderr });
      while (item.action === "conflict") {
        const reply = options.promptAdapter ? await options.promptAdapter.choose(item.name) :
          await terminal!.question(item.name + " [d]iff [o]verwrite [s]kip [b]ackup [a]ll overwrite [n]one [q]uit: ");
        switch (reply.trim().toLowerCase()) {
          case "d": case "diff": {
            const diff = unifiedDiff(await readFile(item.existing), await readFile(item.source), item.name)
              || "Only source attributes changed: " + item.name;
            if (options.promptAdapter) options.promptAdapter.showDiff(diff);
            else process.stderr.write(diff + "\n");
            break;
          }
          case "o": case "overwrite": item.action = "overwrite"; break;
          case "s": case "skip": item.action = "skip"; break;
          case "b": case "backup": item.action = "backup"; break;
          case "a": policy = "overwrite"; item.action = policy; break;
          case "n": policy = "skip"; item.action = policy; break;
          case "q": case "quit": throw new Error("Aborted before writing files");
          default: if (!options.promptAdapter) process.stderr.write("Choose d, o, s, b, a, n, or q.\n");
        }
      }
    }
  } finally { terminal?.close(); }

  const counts = { new: 0, unchanged: 0, overwrite: 0, skip: 0, backup: 0, conflict: 0 };
  for (const item of items) {
    counts[item.action]++;
    if (options.dryRun || ["skip","unchanged"].includes(item.action)) continue;
    await checkedDestination(target, item.name);
    if (item.existing !== item.dest) await checkedDestination(target, options.previousNames!.get(item.name)!);
    await mkdir(path.dirname(item.dest), { recursive: true });
    const temp = path.join(path.dirname(item.dest), ".chezagent-" + randomUUID());
    try {
      await copyFile(item.source, temp, constants.COPYFILE_EXCL);
      if (process.platform !== "win32") await chmod(temp, (await stat(item.source)).mode & 0o777);
      if (item.action === "new") {
        await installNew(temp, item.dest);
      } else {
        if (sha256(await readFile(item.existing)) !== item.previous) throw new Error("Destination changed: " + item.name);
        if (item.action === "backup") {
          const suffix = new Date().toISOString().replace(/[:.]/g, "-") + "-" + randomUUID().slice(0,8);
          const prefix = options.hiddenBackups ? "." : "";
          const backupName = prefix + path.basename(item.existing) + ".chezagent-bak-" + suffix;
          await copyFile(item.existing, path.join(path.dirname(item.existing), backupName), constants.COPYFILE_EXCL);
        }
        if (item.existing === item.dest) await rename(temp, item.dest);
        else {
          await installNew(temp, item.dest);
          await unlink(item.existing);
        }
      }
    } finally { await rm(temp, { force: true }); }
  }
  return { dryRun: !!options.dryRun, counts, items: items.map(({name, action}) => ({ path: name, action })) };
}
