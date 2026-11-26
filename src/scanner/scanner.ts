import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { agentNames, excluded, isSensitive, registry } from "../agents/registry.js";
import { assertRelative, validateFileSet } from "../paths.js";
import { inspectSecrets } from "../security/secrets.js";
import { isBinary } from "../chezmoi/templating.js";
import type { Agent, ScanOptions, ScannedFile } from "../types.js";

export async function scanEnvironment(options: ScanOptions = {}) {
  const homeDir = path.resolve(options.homeDir ?? os.homedir());
  const root = await realpath(homeDir);
  const files: ScannedFile[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  const selected = options.agents ?? agentNames;
  if (selected.some(id => !agentNames.includes(id))) throw new Error("Unknown agent selection");

  async function visit(rel: string, agent: Agent, ancestors: Set<string>, explicit = false): Promise<void> {
    const sensitive = agent === "custom" && !!options.allowSensitive;
    if (excluded(rel, sensitive)) {
      if (explicit) throw new Error("Excluded include path: " + rel);
      return;
    }
    assertRelative(rel);
    const candidate = path.join(root, rel);
    let actual: string;
    try { actual = await realpath(candidate); }
    catch (error) {
      if (!["ENOENT", "ENOTDIR", "ELOOP"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      const link = await lstat(candidate).catch(() => undefined);
      if (link?.isSymbolicLink() || explicit) warnings.push("Missing or broken path: " + rel);
      return;
    }
    const canonical = path.relative(root, actual).split(path.sep).join("/");
    if (!canonical || canonical === ".." || canonical.startsWith("../") || path.isAbsolute(canonical)
        || excluded(canonical, sensitive) || ancestors.has(actual)) {
      warnings.push("Skipped external, excluded, or cyclic path: " + rel);
      return;
    }
    const stat = await lstat(actual);
    if (stat.isDirectory()) {
      const next = new Set(ancestors).add(actual);
      for (const child of (await readdir(actual)).sort()) await visit(rel + "/" + child, agent, next);
    } else if (stat.isFile() && !seen.has(rel)) {
      seen.add(rel);
      const content = await readFile(actual);
      const script = /\.(sh|bash|zsh)$/i.test(rel);
      const executable = script || (process.platform === "win32"
        ? !isBinary(content) && content.subarray(0, 3).toString() === "#!/" && !/\.(ps1|cmd|bat)$/i.test(rel)
        : (stat.mode & 0o111) !== 0);
      const privateMode = isSensitive(path.basename(rel)) || (process.platform !== "win32" && (stat.mode & 0o077) === 0);
      for (const kind of inspectSecrets(content).findings) warnings.push("Possible " + kind + ": " + rel);
      files.push({ agent, targetRelPath: rel, content, executable, privateMode });
    }
  }

  for (const agent of selected) {
    if (agent !== "custom") for (const rel of registry[agent].paths) await visit(rel, agent, new Set());
  }
  for (const input of options.include ?? []) {
    const rel = input.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
    assertRelative(rel);
    await visit(rel, "custom", new Set(), true);
  }
  validateFileSet(files.map(file => file.targetRelPath));
  return { homeDir, files, warnings };
}
