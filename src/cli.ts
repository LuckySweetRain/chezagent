import os from "node:os";
import { Command, InvalidArgumentError, Option } from "commander";
import pc from "picocolors";
import { agentNames, applyBundle, detectChezmoi, inspectBundle, packBundle, scanEnvironment, syncChezmoi, VERSION } from "./index.js";
import type { Agent, ConflictPolicy, EngineMode, Manifest } from "./types.js";

interface Flags {
  home?: string; agents?: Agent[]; include?: string[]; allowSensitive?: boolean; json?: boolean;
  output?: string; portablePaths?: boolean; redactSecrets?: boolean; yes?: boolean;
  conflict?: ConflictPolicy; dryRun?: boolean; engine?: EngineMode; sourceDir?: string; targetHome?: string;
}

function agents(value: string): Agent[] {
  const ids = value.split(",").map(id => id.trim()) as Agent[];
  if (ids.some(id => !agentNames.includes(id))) throw new InvalidArgumentError("Choose from " + agentNames.join(", "));
  return [...new Set(ids)];
}

const selection = (c: Command) => c.option("--agents <csv>", "comma-separated agent IDs", agents);
const json = (c: Command) => c.option("--json", "emit machine-readable JSON");
const scanning = (c: Command) => json(selection(c)).option("--home <path>", "source home directory")
  .option("--include <paths...>", "additional paths relative to the source home")
  .option("--allow-sensitive", "include credential files in explicitly requested paths");
const exportFlags = (c: Command) => scanning(c).option("--redact-secrets", "replace detected plaintext secrets")
  .option("--no-portable-paths", "keep absolute home paths in structured configuration");
const conflicts = (c: Command) => c.addOption(new Option("--conflict <policy>", "existing file policy")
  .choices(["ask","overwrite","skip","backup"]).default("ask"))
  .option("-y, --yes", "overwrite conflicting files").option("--dry-run", "preview changes without writing");
const scanOpts = (o: Flags) => ({ ...o, homeDir: o.home });
const resolveOpts = (o: Flags) => ({ ...o, policy: o.yes ? "overwrite" as const : o.conflict });
const printJson = (value: unknown) => console.log(JSON.stringify(value, null, 2));
const warn = (warnings: string[]) => warnings.forEach(w => console.error(pc.yellow("Warning: " + w)));
function timestamp() {
  const d = new Date();
  const digits = (n: number) => String(n).padStart(2, "0");
  return String(d.getFullYear()) + digits(d.getMonth()+1) + digits(d.getDate()) + "-" + digits(d.getHours()) + digits(d.getMinutes()) + digits(d.getSeconds());
}
function summarize(files: { agent: Agent; size: number }[]) {
  return agentNames.map(agent => {
    const matching = files.filter(f => f.agent === agent);
    return { agent, files: matching.length, bytes: matching.reduce((sum,f) => sum + f.size, 0) };
  }).filter(group => group.files);
}
function printManifest(m: Manifest) {
  console.log(m.createdAt + "  " + m.sourceHostname + "  " + m.sourcePlatform + "/" + m.sourceArch);
  console.log("Agents: " + (m.agents.join(", ") || "none"));
  console.log(m.entries.length + " files, " + m.entries.filter(e => e.isTemplate).length + " templates");
  for (const entry of m.entries) console.log("  " + entry.targetRelPath);
}
function printChanges(r: Awaited<ReturnType<typeof applyBundle>> | Awaited<ReturnType<typeof syncChezmoi>>) {
  console.log((r.dryRun ? "Preview" : "Result") + "  " + Object.entries(r.counts).map(([k,v]) => k + "=" + v).join("  "));
  for (const item of r.items) if (item.action !== "unchanged") console.log(item.action.padEnd(10) + item.path);
}
const cli = new Command().name("chezagent").description("Migrate AI coding agent files with chezmoi source-state bundles.").version(VERSION);

scanning(cli.command("scan").description("Discover agent configurations and secret warnings")).action(async (o: Flags) => {
  const s = await scanEnvironment(scanOpts(o));
  const files = s.files.map(f => ({agent: f.agent, path: f.targetRelPath, size: f.content.length, executable: f.executable}));
  const groups = summarize(files);
  const bytes = groups.reduce((sum, group) => sum + group.bytes, 0);
  if (o.json) printJson({home: s.homeDir, agents: groups, files, bytes, warnings: s.warnings});
  else {
    for (const g of groups) console.log(g.agent.padEnd(15) + g.files + " files  " + g.bytes + " bytes");
    console.log("Total: " + files.length + " files, " + bytes + " bytes");
    warn(s.warnings);
  }
});

exportFlags(cli.command("pack").alias("export").description("Create a verified portable bundle"))
  .option("-o, --output <file>", "new .chezagent.tar.gz file").action(async (o: Flags) => {
    const r = await packBundle(o.output ?? "chezagent-bundle-" + timestamp() + ".chezagent.tar.gz", scanOpts(o));
    if (o.json) printJson(r);
    else { console.log("Packed " + r.manifest.entries.length + " files into " + r.output); warn(r.warnings); }
  });

json(cli.command("inspect <bundle>").description("Verify archive integrity and list managed files")).action(async (bundle: string, o: Flags) => {
  const manifest = await inspectBundle(bundle);
  if (o.json) printJson(manifest); else printManifest(manifest);
});

conflicts(json(selection(cli.command("apply <bundle>").alias("import").description("Stage a bundle and resolve destination conflicts"))))
  .option("--target-home <path>", "destination home directory")
  .addOption(new Option("--engine <mode>", "template materializer").choices(["auto","chezmoi","builtin"]).default("auto"))
  .action(async (bundle: string, o: Flags) => {
    const r = await applyBundle(bundle, { ...resolveOpts(o), targetHomeDir: o.targetHome, engineMode: o.engine });
    if (o.json) printJson(r); else { console.log("Engine: " + r.engine); printChanges(r); }
  });

conflicts(exportFlags(cli.command("sync-chezmoi").description("Sync scanned files into a local chezmoi source directory")))
  .option("--source-dir <path>", "existing or new chezmoi source directory").action(async (o: Flags) => {
    const r = await syncChezmoi({ ...scanOpts(o), ...resolveOpts(o) });
    if (o.json) printJson(r); else { console.log("Source: " + r.sourceDir); printChanges(r); warn(r.warnings); }
  });

json(cli.command("doctor").description("Report runtime, chezmoi installation and detected agents")).option("--home <path>", "source home directory")
  .action(async (o: Flags) => {
    const s = await scanEnvironment(scanOpts(o));
    const native = await detectChezmoi();
    const detected = [...new Set(s.files.map(f => f.agent))];
    const [major, minor] = process.versions.node.split(".").map(Number);
    const supported = major > 18 || major === 18 && minor >= 18;
    if (o.json) printJson({ node: process.version, supported, os: os.platform(), arch: os.arch(), chezmoi: native, agents: detected });
    else {
      console.log("Node " + process.version + (supported ? " (supported)" : " (requires >=18.18)") + "  " + os.platform() + "/" + os.arch());
      console.log(native.version ?? "chezmoi unavailable; built-in renderer available.");
      console.log("Install chezmoi: " + native.installHint);
      console.log("Detected agents: " + (detected.join(", ") || "none"));
    }
  });

cli.parseAsync().catch((error: Error) => { console.error(pc.red("Error: " + error.message)); process.exitCode = 1; });
