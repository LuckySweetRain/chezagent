import { it, expect } from "vitest";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { mkdir, readFile, writeFile, symlink } from "node:fs/promises";
import { createTar, readTar } from "../src/archive/tar.js";
import { applyBundle, inspectBundle, packBundle } from "../src/index.js";
import { command, fixture, put } from "./fixtures.js";

function headerFixture(name: string, type: string) {
  const tar = gunzipSync(createTar(new Map([["file",Buffer.from("sample")]])));
  tar.fill(0,0,100);
  tar.write(name,0,100);
  tar.write(type,156);
  tar.fill(32,148,156);
  const sum = tar.subarray(0,512).reduce((s,b)=>s+b,0);
  tar.write(sum.toString(8).padStart(6,"0") + "\0 ",148);
  return gzipSync(tar);
}
it.each(["../file","/file","C:drive","nested/../file","nested\\file","file:stream","CON.txt"])("rejects unsafe archive name %s", name => {
  expect(()=>readTar(headerFixture(name,"0"))).toThrow(/path/);
});
it.each(["1","2"])("rejects hard and symbolic link headers (%s)", type => {
  expect(()=>readTar(headerFixture("source/file",type))).toThrow(/type/);
});
it("exchanges long UTF-8 paths with an external tar implementation", async () => {
  const dir = await fixture();
  const tar = process.env.CHEZAGENT_TEST_TAR ?? "tar";
  const name = "skills/" + "long-component-0123456789/".repeat(6) + "中文.txt";
  const tarDir = path.relative(process.cwd(), dir).split(path.sep).join("/");
  const bundle = tarDir + "/out.tar.gz", extracted = tarDir + "/extracted";
  const data = Buffer.from("portable");
  await mkdir(extracted);
  await writeFile(bundle, createTar(new Map([[name,data]])));
  const result = await command(dir,tar,["-xzf",bundle,"-C",extracted]);
  expect(result.status,result.output).toBe(0);
  expect(await readFile(path.join(extracted,name))).toEqual(data);
  const external = tarDir + "/system.tar.gz";
  const packed = await command(dir,tar,["--format","pax","-czf",external,"-C",extracted,name]);
  expect(packed.status,packed.output).toBe(0);
  expect(readTar(await readFile(external)).get(name)).toEqual(data);
});
it("rejects altered payload, extra files and inconsistent manifest paths", async () => {
  const root = await fixture(), bundle = path.join(root,"bundle");
  await put(root,".codex/config.toml","content"); await packBundle(bundle,{homeDir:root});
  const good = await readFile(bundle);
  for (const change of ["body","extra","target","template"]) {
    const map = readTar(good);
    const manifest = JSON.parse(map.get("manifest.json")!.toString());
    if (change === "body") map.set("source/" + manifest.entries[0].sourceRelPath,Buffer.from("changed"));
    if (change === "extra") map.set("source/extra",Buffer.from("extra"));
    if (change === "target") manifest.entries[0].targetRelPath = "../invalid";
    if (change === "template") manifest.entries[0].isTemplate = true;
    map.set("manifest.json",Buffer.from(JSON.stringify(manifest)));
    await writeFile(bundle,createTar(map));
    await expect(inspectBundle(bundle)).rejects.toThrow();
  }
});
it("refuses to apply through a destination directory link", async () => {
  const homeDir = await fixture(), targetHomeDir = await fixture(), outside = await fixture();
  await put(homeDir,".codex/config.toml","incoming");
  const bundle = path.join(homeDir,"bundle"); await packBundle(bundle,{homeDir});
  await symlink(outside,path.join(targetHomeDir,".codex"),process.platform === "win32" ? "junction" : "dir");
  await expect(applyBundle(bundle,{targetHomeDir,engineMode:"builtin",policy:"overwrite"})).rejects.toThrow(/destination/);
});
it("ships a two-line LF-only executable wrapper", async () => {
  expect(await readFile("bin/chezagent.js","utf8")).toBe('#!/usr/bin/env node\nimport "../dist/cli.js";\n');
});
it("executes every CLI command, supports aliases and writes parseable JSON", async () => {
  const dir = await fixture(), home = path.join(dir,"home"), target = path.join(dir,"target"), bundle = path.join(dir,"bundle");
  await put(home,".codex/config.toml",'api_key = "sample-credential"');
  const cli = async (...args: string[]) => {
    const r = await command(dir,process.execPath,["bin/chezagent.js",...args,"--json"]);
    expect(r.status,r.output).toBe(0);
    return JSON.parse(r.output);
  };
  expect((await cli("doctor","--home",home)).agents).toContain("codex");
  expect((await cli("scan","--home",home)).warnings.join(" ")).not.toContain("sample-credential");
  expect((await cli("export","--home",home,"-o",bundle,"--redact-secrets")).manifest.redactedSecrets).toBe(true);
  expect((await cli("inspect",bundle)).entries).toHaveLength(1);
  expect((await cli("import",bundle,"--target-home",target,"--engine","builtin","-y")).counts.new).toBe(1);
  expect(await readFile(path.join(target,".codex/config.toml"),"utf8")).toContain("[REDACTED]");
  expect((await cli("sync-chezmoi","--home",home,"--source-dir",path.join(dir,"source"),"--dry-run")).dryRun).toBe(true);
  const invalid = await command(dir,process.execPath,["bin/chezagent.js","apply",bundle,"--conflict","invalid"]);
  expect(invalid.status).toBe(1);
});
