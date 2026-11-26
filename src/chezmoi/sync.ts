import os from "node:os";
import path from "node:path";
import { readdir } from "node:fs/promises";
import { buildSourceState, writeSourceTree } from "../archive/bundle.js";
import { resolveFiles } from "../conflict/resolver.js";
import type { ExportOptions, ManifestEntry, ResolveOptions } from "../types.js";
import { detectChezmoi, runChezmoi, withTempDir } from "./engine.js";
import { checkedDestination, statIfPresent } from "../paths.js";
import { decodeChezmoiSourcePath, encodeChezmoiSourcePath } from "./naming.js";

/** 源文件的属性变化会改变文件名；按目标路径关联旧版本，避免重复管理同一文件。 */
async function previousSourceNames(root: string, entries: ManifestEntry[]) {
  const byDirectory = new Map<string, Map<string, string[]>>();
  const previous = new Map<string, string>();
  for (const entry of entries) {
    const dest = await checkedDestination(root, entry.sourceRelPath);
    const parent = path.dirname(dest);
    if (!byDirectory.has(parent)) {
      const names = new Map<string, string[]>();
      if (await statIfPresent(parent)) {
        for (const name of await readdir(parent)) {
          if (name.startsWith(".")) continue;
          const source = path.relative(root, path.join(parent, name)).split(path.sep).join("/");
          let decoded: ReturnType<typeof decodeChezmoiSourcePath>;
          try { decoded = decodeChezmoiSourcePath(source); }
          catch { continue; }
          const target = decoded.targetRelPath;
          if (![false, true].some(empty => encodeChezmoiSourcePath(target, { ...decoded, empty }) === source)) continue;
          const variants = names.get(target) ?? [];
          variants.push(source);
          names.set(target, variants);
        }
      }
      byDirectory.set(parent, names);
    }
    const variants = byDirectory.get(parent)!.get(entry.targetRelPath) ?? [];
    if (variants.length > 1) throw new Error("Multiple source files manage " + entry.targetRelPath + ": " + variants.join(", "));
    if (variants.length === 1) previous.set(entry.sourceRelPath, variants[0]);
  }
  return previous;
}

export async function syncChezmoi(options: ExportOptions & ResolveOptions & { sourceDir?: string } = {}) {
  let source = options.sourceDir;
  if (!source) {
    const native = await detectChezmoi();
    source = native.available ? await runChezmoi(["source-path"])
      : path.join(options.homeDir ?? os.homedir(), ".local/share/chezmoi");
  }
  const sourceDir = path.resolve(source);
  const { files, manifest, warnings } = await buildSourceState(options);
  const previousNames = await previousSourceNames(sourceDir, manifest.entries);
  return withTempDir(async tmp => {
    const stage = path.join(tmp, "source");
    await writeSourceTree(stage, files);
    const result = await resolveFiles(stage, sourceDir, [...files.keys()], { ...options, previousNames, hiddenBackups: true });
    return { sourceDir, warnings, ...result };
  });
}
