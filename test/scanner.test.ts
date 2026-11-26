import { describe, it, expect } from "vitest";
import path from "node:path";
import { mkdir, symlink } from "node:fs/promises";
import { registry } from "../src/agents/registry.js";
import { scanEnvironment } from "../src/scanner/scanner.js";
import { fixture, put } from "./fixtures.js";

describe("discovery and exclusions", () => {
  it("finds all seven agents and deterministic custom paths", async () => {
    const homeDir = await fixture();
    for (const def of Object.values(registry)) await put(homeDir, def.paths[0], "sample");
    await put(homeDir,"other/.env.example","example");
    await put(homeDir,"other/runner.sh","echo ok");
    for (const name of ["dist/ignore", "node_modules/ignore", "__pycache__/ignore", ".cache/ignore",
      "auth.json", ".credentials.json", ".env", ".env.local", "app.log", "data.sqlite", "key.pem", "key.key", "x.chezagent-bak-1"])
      await put(homeDir, "other/" + name, "excluded");
    const scan = await scanEnvironment({homeDir,include:["other",".codex/config.toml"]});
    expect(scan.files).toHaveLength(9);
    expect(new Set(scan.files.map(f=>f.agent)).size).toBe(8);
    expect(scan.files.find(f=>f.targetRelPath.endsWith("runner.sh"))?.executable).toBe(true);
  });
  it("restricts even broad includes and requires explicit consent for credentials", async () => {
    const homeDir = await fixture();
    await put(homeDir,".codex/auth.json","{}");
    await put(homeDir,".codex/sessions/item","history");
    await put(homeDir,".claude/settings.local.json","{}");
    expect((await scanEnvironment({homeDir,include:[".codex",".claude"]})).files).toEqual([]);
    await expect(scanEnvironment({homeDir,include:[".codex/auth.json"]})).rejects.toThrow(/Excluded/);
    for (const rel of ["../x","C:\\outside","/tmp/out"]) await expect(scanEnvironment({homeDir,include:[rel]})).rejects.toThrow(/path/i);
    expect((await scanEnvironment({homeDir,include:[".codex/auth.json"],allowSensitive:true})).files).toHaveLength(1);
  });
  it("checks the real path even when a candidate parent is a directory link", async () => {
    const homeDir = await fixture(), other = await fixture();
    await put(other,"config.toml","outside");
    await symlink(other,path.join(homeDir,".codex"),process.platform === "win32" ? "junction" : "dir");
    expect((await scanEnvironment({homeDir})).files).toEqual([]);
    await mkdir(path.join(homeDir,"extras"));
    await symlink(path.join(homeDir,"extras"),path.join(homeDir,"extras/loop"),process.platform === "win32" ? "junction" : "dir");
    expect((await scanEnvironment({homeDir,include:["extras"]})).warnings.length).toBeGreaterThan(0);
  });
});
