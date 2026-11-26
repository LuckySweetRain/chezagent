import { expect, it } from "vitest";
import { chmod, readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { applyBundle, detectChezmoi, inspectBundle, packBundle, syncChezmoi } from "../src/index.js";
import { fixture, put } from "./fixtures.js";

const native = await detectChezmoi();
for (const engineMode of ["builtin","chezmoi"] as const) {
  it.skipIf(engineMode === "chezmoi" && !native.available && !process.env.CI)("migrates long UTF-8 paths, binary, empty and executable files with " + engineMode, async () => {
    const root = await fixture(), home = path.join(root,"source"), target = path.join(root,"target home");
    const deep = ".codex/skills/" + ("skill-segment-".repeat(2) + "/").repeat(5) + "中文/启动.sh";
    await put(home,deep,"#!/bin/sh\r\necho ok\r\n");
    await put(home,".codex/skills/empty_file","");
    await put(home,".codex/skills/dot_folder/literal_name.tmpl",Buffer.from([0,255,2]));
    const config = await put(home,".codex/config.toml",'p = "' + home.replace(/\\/g,"/") + '/skills"\nn = "{{ .chezmoi.os }}"\n');
    if (process.platform !== "win32") await chmod(config,0o600);
    const bundle = path.join(root,"migration.chezagent.tar.gz");
    await packBundle(bundle,{homeDir:home});
    const manifest = await inspectBundle(bundle);
    expect(manifest.entries.filter(e=>e.isTemplate)).toHaveLength(1);
    const r = await applyBundle(bundle,{targetHomeDir:target,engineMode});
    expect(r.engine).toBe(engineMode);
    expect(r.counts.new).toBe(4);
    expect(await readFile(path.join(target,deep),"utf8")).toBe("#!/bin/sh\necho ok\n");
    expect(await readFile(path.join(target,".codex/config.toml"),"utf8")).toBe('p = "' + target.replace(/\\/g,"/") + '/skills"\nn = "{{ .chezmoi.os }}"\n');
    expect(await readFile(path.join(target,".codex/skills/dot_folder/literal_name.tmpl"))).toEqual(Buffer.from([0,255,2]));
    expect((await stat(path.join(target,".codex/skills/empty_file"))).size).toBe(0);
    if (process.platform !== "win32") {
      expect((await stat(path.join(target,deep))).mode & 0o111).toBeTruthy();
      expect((await stat(path.join(target,".codex/config.toml"))).mode & 0o777).toBe(0o600);
    }
    expect((await applyBundle(bundle,{targetHomeDir:target,engineMode})).counts.unchanged).toBe(4);
  });
}
it("previews, filters, skips, backs up and overwrites without changing identical files", async () => {
  const root = await fixture(), homeDir = path.join(root,"home"), targetHomeDir = path.join(root,"dest");
  await put(homeDir,".codex/config.toml","new");
  await put(homeDir,".cursor/mcp.json","{}");
  const dest = await put(targetHomeDir,".codex/config.toml","old");
  const bundle = path.join(root,"bundle");
  await packBundle(bundle,{homeDir});
  const opts = { targetHomeDir, engineMode:"builtin", agents:["codex"] } as const;
  const apply = (policy: "skip" | "overwrite" | "backup", dryRun = false) => applyBundle(bundle,{...opts, agents:["codex"], policy, dryRun});
  expect((await apply("backup",true)).counts.backup).toBe(1);
  expect(await readdir(path.dirname(dest))).toEqual(["config.toml"]);
  expect((await apply("skip")).counts.skip).toBe(1);
  expect(await readFile(dest,"utf8")).toBe("old");
  expect((await apply("backup")).counts.backup).toBe(1);
  const backup = (await readdir(path.dirname(dest))).find(p=>p.includes(".chezagent-bak-"));
  expect(await readFile(path.join(path.dirname(dest),backup!),"utf8")).toBe("old");
  await put(targetHomeDir,".codex/config.toml","again");
  expect((await apply("overwrite")).counts.overwrite).toBe(1);
  expect(await readFile(dest,"utf8")).toBe("new");
  expect(await readdir(targetHomeDir)).toEqual([".codex"]);
});
it("collects every decision before writing and supports diff, abort, all and none", async () => {
  const root = await fixture(), homeDir = path.join(root,"home"), targetHomeDir = path.join(root,"dest");
  for (const name of ["new","one","two"]) await put(homeDir,".codex/rules/" + name,"incoming\n");
  for (const name of ["one","two"]) await put(targetHomeDir,".codex/rules/" + name,"existing\n");
  const bundle = path.join(root,"bundle"); await packBundle(bundle,{homeDir});
  const opts = {targetHomeDir,engineMode:"builtin" as const};
  await expect(applyBundle(bundle,{...opts,isInteractive:false})).rejects.toThrow(/--conflict/);
  const diffs: string[] = [];
  const run = (...keys: string[]) => applyBundle(bundle,{...opts, promptAdapter:{
    choose: async () => keys.shift() ?? "q", showDiff: diff => diffs.push(diff)
  }});
  await expect(run("d","b","q")).rejects.toThrow(/Aborted/);
  expect(diffs[0]).toContain("-existing\n+incoming");
  expect((await readdir(path.join(targetHomeDir,".codex/rules"))).sort()).toEqual(["one","two"]);
  expect((await run("n")).counts.skip).toBe(2);
  expect((await run("a")).counts.overwrite).toBe(2);
});
it("syncs encoded source files through the same conflict policies", async () => {
  const root = await fixture(), homeDir = path.join(root,"home"), sourceDir = path.join(root,"repo");
  await put(homeDir,".codex/config.toml",'p = "' + homeDir.replace(/\\/g,"/") + '"');
  const opts = {homeDir,sourceDir};
  expect((await syncChezmoi({...opts,dryRun:true})).counts.new).toBe(2);
  await expect(stat(sourceDir)).rejects.toMatchObject({code:"ENOENT"});
  await syncChezmoi(opts);
  const rel = "dot_codex/config.toml.tmpl";
  expect(await readFile(path.join(sourceDir,rel),"utf8")).toContain("agentHomeDir");
  await put(sourceDir,rel,"edited");
  expect((await syncChezmoi({...opts,policy:"backup"})).counts.backup).toBe(1);
  await put(homeDir,".codex/config.toml","plain");
  expect((await syncChezmoi({...opts,policy:"skip"})).counts.skip).toBe(1);
  await expect(stat(path.join(sourceDir,"dot_codex/config.toml"))).rejects.toMatchObject({code:"ENOENT"});
  expect((await syncChezmoi({...opts,policy:"backup"})).counts.backup).toBe(1);
  await expect(stat(path.join(sourceDir,rel))).rejects.toMatchObject({code:"ENOENT"});
  const names = await readdir(path.join(sourceDir,"dot_codex"));
  expect(names.filter(n=>!n.startsWith("."))).toEqual(["config.toml"]);
  expect(await readFile(path.join(sourceDir,"dot_codex/config.toml"),"utf8")).toBe("plain");
});
