import { isBinary } from "../chezmoi/templating.js";

/** 用最长公共子序列定位修改，限制大文件的内存开销。 */
export function unifiedDiff(before: Buffer, after: Buffer, name: string): string {
  if (before.equals(after)) return "";
  if (isBinary(before) || isBinary(after)) return "Binary files differ: " + name;
  const lines = (data: Buffer) => data.toString("utf8").match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const a = lines(before), b = lines(after);
  const changes: [string, string][] = [];
  let first = 0, endA = a.length, endB = b.length;
  while (first < endA && first < endB && a[first] === b[first]) first++;
  while (endA > first && endB > first && a[endA-1] === b[endB-1]) { endA--; endB--; }
  const start = Math.max(0, first - 3), tail = Math.min(3, a.length - endA);
  for (const line of a.slice(start, first)) changes.push([" ", line]);
  const rows = endA - first, cols = endB - first;
  let i = first, j = first;
  if ((rows + 1) * (cols + 1) <= 1_000_000) {
    const table = new Uint32Array((rows + 1) * (cols + 1));
    const at = (x: number, y: number) => (x - first) * (cols + 1) + y - first;
    for (let x = endA-1; x >= first; x--) for (let y = endB-1; y >= first; y--) {
      table[at(x,y)] = a[x] === b[y] ? 1 + table[at(x+1,y+1)] : Math.max(table[at(x+1,y)], table[at(x,y+1)]);
    }
    while (i < endA && j < endB) {
      if (a[i] === b[j]) { changes.push([" ", a[i++]]); j++; }
      else if (table[at(i+1,j)] >= table[at(i,j+1)]) changes.push(["-", a[i++]]);
      else changes.push(["+", b[j++]]);
    }
  }
  while (i < endA) changes.push(["-", a[i++]]);
  while (j < endB) changes.push(["+", b[j++]]);
  for (const line of a.slice(endA, endA + tail)) changes.push([" ", line]);
  const range = (end: number) => (end + tail === start ? start : start + 1) + "," + (end + tail - start);
  return "--- a/" + name + "\n+++ b/" + name + "\n@@ -" + range(endA) + " +" + range(endB) + " @@\n"
    + changes.map(([sign, line]) => sign + line + (line.endsWith("\n") ? "" : "\n\\ No newline at end of file\n")).join("");
}
