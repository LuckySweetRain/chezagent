import { afterEach } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { openSync, closeSync } from "node:fs";
import { spawnSync } from "node:child_process";

const temporary: string[] = [];
export async function fixture() {
  const root = path.resolve("test/results");
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(path.join(root, "case-"));
  temporary.push(dir);
  return dir;
}
afterEach(async () => {
  await Promise.all(temporary.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});
export async function put(root: string, rel: string, content: string | Buffer) {
  const file = path.join(root, rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
  return file;
}
export async function command(dir: string, program: string, args: string[]) {
  const log = path.join(dir, "process.log");
  const fd = openSync(log, "w");
  try {
    const result = spawnSync(program, args, { stdio: ["ignore", fd, fd], windowsHide: true, timeout: 30000 });
    if (result.error) throw result.error;
    return { status: result.status, output: await readFile(log, "utf8") };
  } finally { closeSync(fd); }
}
