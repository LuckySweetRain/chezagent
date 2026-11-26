import { gzipSync, gunzipSync } from "node:zlib";
import { assertRelative, validateFileSet } from "../paths.js";

const BLOCK = 512;
export const archiveLimit = 128 * 1024 * 1024;
const padding = (size: number) => (BLOCK - size % BLOCK) % BLOCK;

function header(name: string, size: number, type: string): Buffer {
  const h = Buffer.alloc(BLOCK);
  const octal = (value: number, offset: number, length: number) =>
    h.write(value.toString(8).padStart(length - 1, "0"), offset, length - 1, "ascii");
  h.write(name, 0, 100, "utf8");
  octal(0o644, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(size, 124, 12);
  octal(0, 136, 12);
  h.fill(32, 148, 156);
  h.write(type, 156);
  h.write("ustar\0" + "00", 257);
  octal(h.reduce((sum, byte) => sum + byte, 0), 148, 7);
  h[155] = 32;
  return h;
}

/** PAX 的记录长度包含长度字段本身，且按 UTF-8 字节计数。 */
function paxPath(name: string): Buffer {
  const field = " path=" + name + "\n";
  const bytes = Buffer.byteLength(field);
  let length = bytes + 1;
  while (length !== bytes + String(length).length) length = bytes + String(length).length;
  return Buffer.from(String(length) + field);
}

export function createTar(files: Map<string, Buffer>): Buffer {
  if (files.size > 50000) throw new Error("Too many bundle entries");
  validateFileSet(files.keys());
  const chunks: Buffer[] = [];
  let total = 2 * BLOCK;
  function add(name: string, content: Buffer, type: string) {
    total += BLOCK + content.length + padding(content.length);
    if (total > archiveLimit) throw new Error("Bundle exceeds 128 MiB uncompressed limit");
    chunks.push(header(name, content.length, type), content, Buffer.alloc(padding(content.length)));
  }
  for (const [name, content] of files) {
    const long = Buffer.byteLength(name) > 100 || /[^\x20-\x7e]/.test(name);
    if (long) add("PaxHeaders/entry", paxPath(name), "x");
    add(long ? "PaxFile" : name, content, "0");
  }
  chunks.push(Buffer.alloc(2 * BLOCK));
  return gzipSync(Buffer.concat(chunks));
}

function paxFields(data: Buffer) {
  const fields = new Map<string, string>();
  for (let pos = 0; pos < data.length;) {
    const space = data.indexOf(32, pos);
    const digits = data.toString("ascii", pos, space);
    const end = pos + Number(digits);
    if (space < pos || !/^[1-9]\d*$/.test(digits) || end > data.length || end <= space + 2 || data[end-1] !== 10)
      throw new Error("Invalid PAX record");
    const field = data.toString("utf8", space + 1, end - 1);
    const eq = field.indexOf("=");
    if (eq < 1) throw new Error("Invalid PAX field");
    fields.set(field.slice(0,eq), field.slice(eq+1));
    pos = end;
  }
  return fields;
}

/** 在内存中校验整个归档，仅返回普通文件；不向系统解包器传递归档路径。 */
export function readTar(archive: Buffer): Map<string, Buffer> {
  const raw = gunzipSync(archive, { maxOutputLength: archiveLimit });
  const files = new Map<string, Buffer>();
  let pos = 0;
  let pending: string | undefined;
  const directories = new Set<string>();
  while (pos + BLOCK <= raw.length) {
    const h = raw.subarray(pos, pos + BLOCK);
    pos += BLOCK;
    if (h.every(byte => byte === 0)) {
      if (pending || raw.length - pos < BLOCK || raw.subarray(pos).some(byte => byte !== 0)) throw new Error("Invalid tar terminator");
      validateFileSet(files.keys());
      return files;
    }
    const field = (start: number, length: number) => h.toString("utf8", start, start + length).split("\0")[0];
    const number = (start: number, length: number) => {
      const value = field(start, length).trim();
      if (!/^[0-7]+$/.test(value)) throw new Error("Invalid tar numeric field");
      return parseInt(value, 8);
    };
    const sum = h.reduce((s, byte, i) => s + (i >= 148 && i < 156 ? 32 : byte), 0);
    if (sum !== number(148, 8)) throw new Error("Invalid tar checksum");
    const size = number(124, 12);
    if (pos + size + padding(size) > raw.length) throw new Error("Truncated tar entry");
    const data = raw.subarray(pos, pos + size);
    pos += size + padding(size);
    const prefix = field(345, 155);
    const short = (prefix ? prefix + "/" : "") + field(0, 100);
    const type = field(156, 1);
    const clean = (name: string) => name.replace(/^\.\//, "").replace(/\/$/, "");
    assertRelative(clean(short));
    if (type === "x" || type === "L") {
      if (pending !== undefined) throw new Error("Stacked extended tar headers");
      if (type === "x") {
        const fields = paxFields(data);
        if (fields.has("size") || fields.has("linkpath") || [...fields.keys()].some(k => k.startsWith("GNU.sparse")))
          throw new Error("Unsupported PAX entry attributes");
        pending = fields.get("path");
      } else pending = data.toString("utf8").replace(/\0$/, "");
      if (pending !== undefined) assertRelative(clean(pending));
      continue;
    }
    const name = clean(pending ?? short);
    pending = undefined;
    assertRelative(name);
    if (files.has(name) || directories.has(name)) throw new Error("Duplicate tar entry: " + name);
    if (type === "5" && size === 0) { directories.add(name); continue; }
    if (type !== "" && type !== "0") throw new Error("Unsupported tar entry type: " + type);
    if (files.size >= 50000) throw new Error("Too many bundle entries");
    files.set(name, data);
  }
  throw new Error("Missing tar terminator");
}
