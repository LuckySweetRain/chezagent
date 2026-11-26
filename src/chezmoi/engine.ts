import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { chmod, lstat, mkdir, mkdtemp, open, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { checkedDestination, statIfPresent, validateFileSet } from "../paths.js";
import { writeSourceTree } from "../archive/bundle.js";
import { decodeChezmoiSourcePath, encodeChezmoiSourcePath } from "./naming.js";
import { renderTemplate } from "./templating.js";
import type { EngineMode } from "../types.js";

/** 将原生进程输出保存在私有临时目录中，兼容不支持命名管道的 Windows 环境。 */
export function runChezmoi(args: string[], timeout = 120000): Promise<string> {
  return withTempDir(async dir => {
    const stdout = path.join(dir, "stdout");
    const stderr = path.join(dir, "stderr");
    const out = await open(stdout, "wx", 0o600);
    try {
      const err = await open(stderr, "wx", 0o600);
      try {
        const status = await new Promise<number | null>((resolve, reject) => {
          const child = spawn(process.platform === "win32" ? "chezmoi.exe" : "chezmoi", args,
            { stdio: ["ignore", out.fd, err.fd], windowsHide: true, timeout });
          child.once("error", reject);
          child.once("close", resolve);
        });
        if (status !== 0) throw new Error("chezmoi failed (" + status + "): " + (await readFile(stderr, "utf8")).trim());
        return (await readFile(stdout, "utf8")).trim();
      } finally { await err.close(); }
    } finally { await out.close(); }
  });
}
export async function detectChezmoi() {
  const binaryPath = process.platform === "win32" ? "chezmoi.exe" : "chezmoi";
  const installHint = process.platform === "win32" ? "winget install twpayne.chezmoi"
    : process.platform === "darwin" ? "brew install chezmoi" : "sh -c \"$(curl -fsLS get.chezmoi.io)\" -- -b ~/.local/bin";
  try {
    const version = await runChezmoi(["--version"], 10000);
    return { available: true, version, binaryPath, installHint };
  } catch { return { available: false, installHint }; }
}

export async function withTempDir<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(path.join(os.tmpdir(), "chezagent-"));
  try { return await work(root); }
  finally { await rm(root, { recursive: true, force: true }); }
}

interface MaterializeParams { sourceDir: string; stagingDir: string; targetHomeDir: string; engineMode?: EngineMode }

export async function materializeSourceTree({sourceDir, stagingDir, targetHomeDir, engineMode = "auto"}: MaterializeParams) {
  if (!["auto","builtin","chezmoi"].includes(engineMode)) throw new Error("Invalid engine mode");
  const home = path.resolve(targetHomeDir).replace(/\\/g, "/");
  const files = new Map<string, Buffer>();
  const targets = [];
  // 快照只包含允许的普通文件；原生引擎不会接触未检查的配置、脚本或模板。
  async function walk(dir: string, parent: string): Promise<void> {
    for (const item of await readdir(dir, { withFileTypes: true })) {
      const rel = parent + item.name;
      if (rel === ".gitattributes" || rel === ".chezmoiignore") continue;
      if (item.isDirectory()) await walk(path.join(dir,item.name), rel + "/");
      else if (item.isFile()) files.set(rel, await readFile(path.join(dir,item.name)));
      else throw new Error("Unsupported source entry: " + rel);
    }
  }
  if (!(await lstat(sourceDir)).isDirectory()) throw new Error("Invalid source directory");
  await walk(sourceDir, "");
  for (const [rel, data] of files) {
    const decoded = decodeChezmoiSourcePath(rel);
    if (encodeChezmoiSourcePath(decoded.targetRelPath, { ...decoded, empty: data.length === 0 }) !== rel)
      throw new Error("Unsupported source attributes: " + rel);
    const content = decoded.isTemplate ? renderTemplate(data, home) : data;
    targets.push({ ...decoded, content });
  }
  validateFileSet(targets.map(t => t.targetRelPath));
  if (await statIfPresent(stagingDir)) {
    if (!(await lstat(stagingDir)).isDirectory() || (await readdir(stagingDir)).length) throw new Error("Staging directory must be empty");
  } else await mkdir(stagingDir, { recursive: true, mode: 0o700 });

  const native = engineMode === "builtin" ? undefined : await detectChezmoi();
  if (engineMode === "chezmoi" && !native?.available) throw new Error("chezmoi unavailable. " + native?.installHint);
  if (native?.available) {
    await withTempDir(async root => {
      const source = path.join(root, "source");
      await writeSourceTree(source, files);
      const config = path.join(root, "chezmoi.toml");
      await writeFile(config, "[data]\nagentHomeDir = " + JSON.stringify(home) + "\n");
      await runChezmoi(["apply", "--source", source, "--destination", path.resolve(stagingDir),
        "--config", config, "--persistent-state", path.join(root,"state"), "--cache", path.join(root,"cache"),
        "--force", "--no-tty", "--include", "dirs,files"]);
    });
  }
  for (const t of targets) {
    const dest = await checkedDestination(stagingDir, t.targetRelPath);
    if (native?.available) {
      if (!(await readFile(dest)).equals(t.content)) throw new Error("Unexpected native rendering: " + t.targetRelPath);
    } else {
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, t.content, { flag: "wx" });
    }
    if (process.platform !== "win32") await chmod(dest, t.privateMode ? (t.executable ? 0o700 : 0o600) : (t.executable ? 0o755 : 0o644));
  }
  return native?.available ? "chezmoi" : "builtin";
}
