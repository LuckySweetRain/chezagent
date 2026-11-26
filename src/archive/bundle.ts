import { hostname } from "node:os";
import path from "node:path";
import { mkdir, open, readFile, rm, stat } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { agentNames } from "../agents/registry.js";
import { scanEnvironment } from "../scanner/scanner.js";
import { checkedDestination, installNew, sha256, validateFileSet } from "../paths.js";
import { encodeChezmoiSourcePath } from "../chezmoi/naming.js";
import { renderTemplate, transformFileForSource } from "../chezmoi/templating.js";
import { inspectSecrets } from "../security/secrets.js";
import { archiveLimit, createTar, readTar } from "./tar.js";
import { VERSION, type Manifest, type ExportOptions } from "../types.js";

export const sourceAttributes = "* text=auto eol=lf\n*.sh text eol=lf\nbin/* text eol=lf\n*.ps1 text eol=crlf\n*.cmd text eol=crlf\n";

export async function buildSourceState(options: ExportOptions = {}) {
  const scan = await scanEnvironment(options);
  const files = new Map<string, Buffer>([[".gitattributes", Buffer.from(sourceAttributes)]]);
  const manifest: Manifest = {
    schemaVersion: 1, tool: "chezagent", toolVersion: VERSION, createdAt: new Date().toISOString(),
    sourcePlatform: process.platform, sourceArch: process.arch, sourceHostname: hostname(),
    portablePaths: options.portablePaths ?? true, redactedSecrets: !!options.redactSecrets, agents: [], entries: []
  };
  for (const file of scan.files) {
    const cleaned = inspectSecrets(file.content, options.redactSecrets).content;
    const { content, isTemplate } = transformFileForSource(cleaned, file.targetRelPath, scan.homeDir, manifest.portablePaths);
    const { targetRelPath, executable, privateMode, agent } = file;
    const sourceRelPath = encodeChezmoiSourcePath(targetRelPath, { executable, privateMode, isTemplate, empty: content.length === 0 });
    files.set(sourceRelPath, content);
    manifest.entries.push({ targetRelPath, sourceRelPath, executable, privateMode, agent, isTemplate, size: content.length, sha256: sha256(content) });
  }
  validateFileSet(files.keys());
  manifest.agents = [...new Set(manifest.entries.map(e => e.agent))];
  return { manifest, files, warnings: scan.warnings };
}

export async function packBundle(output: string, options: ExportOptions = {}) {
  const { manifest, files, warnings } = await buildSourceState(options);
  const archive = new Map<string, Buffer>([["manifest.json", Buffer.from(JSON.stringify(manifest, null, 2))]]);
  for (const [name, data] of files) archive.set("source/" + name, data);
  const content = createTar(archive);
  const temp = path.join(path.dirname(output), ".chezagent-" + randomUUID());
  const handle = await open(temp, "wx", 0o600);
  try {
    try { await handle.writeFile(content); } finally { await handle.close(); }
    await installNew(temp, output);
  } finally { await rm(temp, { force: true }); }
  return { output: path.resolve(output), manifest, warnings };
}

export async function readBundle(bundle: string) {
  if ((await stat(bundle)).size > archiveLimit + 1024 * 1024) throw new Error("Compressed bundle exceeds size limit");
  const archive = readTar(await readFile(bundle));
  const manifest: Manifest = JSON.parse(archive.get("manifest.json")?.toString("utf8") ?? "null");
  if (!manifest || manifest.schemaVersion !== 1 || manifest.tool !== "chezagent" ||
      !Array.isArray(manifest.entries) || !Array.isArray(manifest.agents) ||
      ![manifest.createdAt, manifest.toolVersion, manifest.sourceArch, manifest.sourcePlatform, manifest.sourceHostname].every(v => typeof v === "string") ||
      typeof manifest.portablePaths !== "boolean" || typeof manifest.redactedSecrets !== "boolean") throw new Error("Invalid bundle manifest");
  const attrs = archive.get("source/.gitattributes");
  if (!attrs || attrs.toString() !== sourceAttributes) throw new Error("Invalid source attributes");
  const files = new Map<string, Buffer>([[".gitattributes", attrs]]);
  validateFileSet(manifest.entries.map(e => e.targetRelPath));
  validateFileSet([".gitattributes", ...manifest.entries.map(e => e.sourceRelPath)]);
  for (const entry of manifest.entries) {
    if (!agentNames.includes(entry.agent) || typeof entry.isTemplate !== "boolean" || typeof entry.executable !== "boolean" ||
        (entry.privateMode !== undefined && typeof entry.privateMode !== "boolean")) throw new Error("Invalid entry attributes");
    const data = archive.get("source/" + entry.sourceRelPath);
    if (!data || entry.size !== data.length || sha256(data) !== entry.sha256) throw new Error("Missing or corrupt source: " + entry.sourceRelPath);
    if (entry.sourceRelPath !== encodeChezmoiSourcePath(entry.targetRelPath, { ...entry, empty: data.length === 0 })) throw new Error("Inconsistent source path");
    if (entry.isTemplate) renderTemplate(data, "");
    files.set(entry.sourceRelPath, data);
  }
  const agents = new Set(manifest.entries.map(e => e.agent));
  if (manifest.agents.length !== agents.size || ![...agents].every(a => manifest.agents.includes(a))) throw new Error("Inconsistent agent list");
  if (archive.size !== files.size + 1) throw new Error("Unexpected file in bundle");
  return { manifest, files };
}

export async function inspectBundle(bundle: string) { return (await readBundle(bundle)).manifest; }

/** 仅向新建的源目录写入已校验的数据，所有文件均独占创建。 */
export async function writeSourceTree(root: string, files: Map<string, Buffer>) {
  validateFileSet(files.keys());
  await mkdir(root, { mode: 0o700 });
  for (const [name, data] of files) {
    const dest = await checkedDestination(root, name);
    await mkdir(path.dirname(dest), { recursive: true });
    const handle = await open(dest, "wx", 0o600);
    try { await handle.writeFile(data); } finally { await handle.close(); }
  }
}

export async function extractBundle(bundle: string, newSourceDir: string) {
  const { manifest, files } = await readBundle(bundle);
  await writeSourceTree(newSourceDir, files);
  return manifest;
}
