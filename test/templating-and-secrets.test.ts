import { it, expect } from "vitest";
import { transformFileForSource as transform, renderTemplate } from "../src/chezmoi/templating.js";
import { inspectSecrets } from "../src/security/secrets.js";

it("translates all Windows home variants and restores literal template syntax exactly once", () => {
  const home = "C:\\Users\\alice";
  const input = 'C:\\\\Users\\\\alice\\\\tool C:\\Users\\alice\\tool C:/Users/alice/中文 ' +
    'C:/Users/alice2/tool {{ user }} }} {{ .chezmoi.os }}';
  const t = transform(Buffer.from(input), "a.jsonc", home);
  expect(t.isTemplate).toBe(true);
  expect(renderTemplate(t.content,"/target").toString()).toBe('/target\\\\tool /target\\tool /target/中文 C:/Users/alice2/tool {{ user }} }} {{ .chezmoi.os }}');
});

it.each(["/home/alice","/Users/alice"])("checks path boundaries for %s", home => {
  const t = transform(Buffer.from(home + " '" + home + "'\n" + home + "2/x " + home), "a.toml", home);
  expect(renderTemplate(t.content,"Z:/new").toString()).toBe("Z:/new 'Z:/new'\n" + home + "2/x Z:/new");
});
it("leaves unmatched templates, root paths, ordinary text and binary bytes alone", () => {
  for (const [file,home] of [["a.json","/"],["a.toml","C:\\"],["a.md","/home/u"],["a.yml","/missing"]]) {
    const content = Buffer.from("{{ me }} /home/u/config C:\\foo");
    expect(transform(content,file,home)).toEqual({content,isTemplate:false});
  }
  const binary = Buffer.from([0,13,10,255]);
  expect(transform(binary,"a.sh","/home/a").content).toEqual(binary);
  expect(transform(Buffer.from("/home/user"),"x.yaml","/home/user",false).isTemplate).toBe(false);
});
it("normalizes shell scripts and shebangs and preserves batch line endings", () => {
  for (const file of ["job.sh","job.zsh","job.bash","job"]) {
    expect(transform(Buffer.from("#!/bin/sh\r\necho hi\r\n"),file,"/home/u").content.toString()).toBe("#!/bin/sh\necho hi\n");
  }
  expect(transform(Buffer.from("@echo off\r\n"),"x.cmd","/home/u").content.toString()).toBe("@echo off\r\n");
});
it("renders the documented standalone variables and rejects other template actions", () => {
  const data = Buffer.from("{{ .chezmoi.homeDir }} {{ .chezmoi.os }} {{ .chezmoi.arch }}");
  const os = process.platform === "win32" ? "windows" : process.platform;
  const arch = process.arch === "x64" ? "amd64" : process.arch;
  expect(renderTemplate(data,"/dest").toString()).toBe(["/dest",os,arch].join(" "));
  expect(()=>renderTemplate(Buffer.from("{{ .unknown }}"),"/dest")).toThrow(/Unsupported/);
});
it("detects and redacts credential values without logging them or changing placeholders", () => {
  const token = "ghp_" + "a".repeat(32);
  const raw = Buffer.from(JSON.stringify({ github:token, api_key:"test-secret-value", token:"\u0024{API_TOKEN}" }));
  const scan = inspectSecrets(raw);
  expect(scan.content).toEqual(raw);
  expect(scan.findings).toHaveLength(2);
  expect(scan.findings.join(" ")).not.toContain(token);
  expect(JSON.parse(inspectSecrets(raw,true).content.toString())).toEqual({github:"[REDACTED]",api_key:"[REDACTED]",token:"\u0024{API_TOKEN}"});
});
