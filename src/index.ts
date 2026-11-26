import os from "node:os";
import path from "node:path";
import { readBundle, writeSourceTree } from "./archive/bundle.js";
import { materializeSourceTree, withTempDir } from "./chezmoi/engine.js";
import { resolveFiles } from "./conflict/resolver.js";
import { agentNames } from "./agents/registry.js";
import type { ApplyOptions } from "./types.js";

export * from "./types.js";
export { registry, agentNames } from "./agents/registry.js";
export { scanEnvironment } from "./scanner/scanner.js";
export { inspectSecrets } from "./security/secrets.js";
export { encodeChezmoiSourcePath, decodeChezmoiSourcePath } from "./chezmoi/naming.js";
export { transformFileForSource, renderTemplate } from "./chezmoi/templating.js";
export { detectChezmoi, materializeSourceTree } from "./chezmoi/engine.js";
export { syncChezmoi } from "./chezmoi/sync.js";
export { packBundle, extractBundle, inspectBundle, buildSourceState } from "./archive/bundle.js";
export { unifiedDiff } from "./conflict/diff.js";
export { resolveFiles } from "./conflict/resolver.js";

export async function applyBundle(bundle: string, options: ApplyOptions = {}) {
  const { manifest, files } = await readBundle(bundle);
  const target = path.resolve(options.targetHomeDir ?? os.homedir());
  if (options.agents?.some(id => !agentNames.includes(id))) throw new Error("Unknown agent selection");
  const entries = manifest.entries.filter(e => !options.agents || options.agents.includes(e.agent));
  return withTempDir(async tmp => {
    const sourceDir = path.join(tmp, "source"), stagingDir = path.join(tmp, "staging");
    await writeSourceTree(sourceDir, new Map(entries.map(e => [e.sourceRelPath, files.get(e.sourceRelPath)!])));
    const engine = await materializeSourceTree({ sourceDir, stagingDir, targetHomeDir: target, engineMode: options.engineMode });
    return { engine, ...await resolveFiles(stagingDir, target, entries.map(e => e.targetRelPath), options) };
  });
}
