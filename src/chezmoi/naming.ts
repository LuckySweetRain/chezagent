import { assertRelative } from "../paths.js";

const reserved = /^(?:dot|exact|private|readonly|empty|executable|literal|encrypted|symlink|run|modify|create|remove|external|once|onchange|before|after)_/;

function encodeName(name: string): string {
  if (name.startsWith(".")) return "dot_" + name.slice(1);
  return (reserved.test(name) ? "literal_" : "") + name;
}

function decodeName(name: string): string {
  if (name.startsWith("dot_")) return "." + name.slice(4);
  return name.replace(/^literal_/, "");
}

export function encodeChezmoiSourcePath(relTargetPath: string, opts: {
  executable: boolean; isTemplate: boolean; privateMode?: boolean; empty?: boolean;
}): string {
  assertRelative(relTargetPath);
  const names = relTargetPath.split("/");
  const file = encodeName(names.pop()!);
  const literalSuffix = /\.(tmpl|literal)$/.test(file) && !opts.isTemplate;
  const base = (opts.privateMode ? "private_" : "") + (opts.empty ? "empty_" : "")
    + (opts.executable ? "executable_" : "") + file
    + (literalSuffix ? ".literal" : "") + (opts.isTemplate ? ".tmpl" : "");
  return [...names.map(encodeName), base].join("/");
}

export function decodeChezmoiSourcePath(sourceRelPath: string) {
  assertRelative(sourceRelPath);
  const segments = sourceRelPath.split("/");
  let file = segments.pop()!;
  const privateMode = file.startsWith("private_");
  if (privateMode) file = file.slice(8);
  file = file.replace(/^empty_/, "");
  const executable = file.startsWith("executable_");
  if (executable) file = file.slice(11);
  const isTemplate = file.endsWith(".tmpl");
  file = file.replace(/\.(tmpl|literal)$/, "");
  const targetRelPath = [...segments.map(decodeName), decodeName(file)].join("/");
  assertRelative(targetRelPath);
  return { targetRelPath, executable, privateMode, isTemplate };
}
