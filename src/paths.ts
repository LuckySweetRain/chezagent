import path from "node:path";
import { copyFile, link, lstat } from "node:fs/promises";
import { constants } from "node:fs";
import { createHash } from "node:crypto";

/** 在所有平台上采用同一套路径限制，避免盘符、设备名及文件流产生歧义。 */
export function assertRelative(name: string): void {
  for (const part of name.split("/")) {
    if (!part || /[<>:"\\|?*\x00-\x1f]/.test(part) || /[ .]$/.test(part)
        || /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(\.|$)/i.test(part)
        || /^(\.git|\.codex-tasks)$/i.test(part)) {
      throw new Error("Unsafe or non-portable path: " + JSON.stringify(name));
    }
  }
}

export function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

/** 独占发布已写完的临时文件；没有硬链接的文件系统使用独占复制。 */
export async function installNew(temp: string, dest: string) {
  try { await link(temp, dest); }
  catch (error) {
    if (!["EPERM","ENOTSUP","EOPNOTSUPP","ENOSYS"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
    await copyFile(temp, dest, constants.COPYFILE_EXCL);
  }
}

export async function statIfPresent(file: string) {
  try { return await lstat(file); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return undefined;
  }
}

/** 对目标根目录及其下每级路径检查链接；祖先必须是普通目录。 */
export async function checkedDestination(root: string, relative: string): Promise<string> {
  assertRelative(relative);
  let dest = path.resolve(root);
  const rootStat = await statIfPresent(dest);
  if (rootStat && !rootStat.isDirectory()) throw new Error("Invalid destination root: " + dest);
  const parts = relative.split("/");
  for (const [i, part] of parts.entries()) {
    dest = path.join(dest, part);
    const stat = await statIfPresent(dest);
    if (stat && !(i === parts.length - 1 ? stat.isFile() : stat.isDirectory())) {
      throw new Error("Unsafe destination type: " + dest);
    }
  }
  return dest;
}

/** 同时检查大小写、Unicode 等价路径以及文件和目录的冲突。 */
export function validateFileSet(paths: Iterable<string>): void {
  const seen = new Map<string, { name: string; file: boolean }>();
  for (const name of paths) {
    assertRelative(name);
    let prefix = "";
    for (const part of name.split("/")) {
      prefix = prefix ? prefix + "/" + part : part;
      const key = prefix.normalize("NFC").toLowerCase();
      const file = prefix === name;
      const old = seen.get(key);
      if (old && (old.file || file || old.name !== prefix)) throw new Error("Path collision: " + prefix);
      seen.set(key, { name: prefix, file });
    }
  }
}
