import { isBinary } from "../chezmoi/templating.js";

const provider = /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{30,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{12,})\b/g;
const assigned = /((?:["']?[\w-]*(?:api[_-]?key|token|password|secret)["']?)\s*[:=]\s*)(["'])([^"'\r\n]+)\2/gi;
const bare = /(\b[\w-]*(?:api[_-]?key|token|password|secret)\s*[:=]\s*)([A-Za-z0-9_./+=-]{8,})/gi;

export function inspectSecrets(content: Buffer, redact = false) {
  const findings = new Set<string>();
  if (isBinary(content)) return { content, findings: [] as string[] };
  const text = content.toString("utf8");
  function replaceValue(value: string, kind: string): string {
    if (/^(?:\$\{|\$[A-Z_]|{{|<|\[REDACTED\]|env:)/i.test(value)) return value;
    findings.add(kind);
    return redact ? "[REDACTED]" : value;
  }
  const cleaned = text
    .replace(assigned, (_, prefix, quote, value) => prefix + quote + replaceValue(value, "credential assignment") + quote)
    .replace(bare, (_, prefix, value) => prefix + replaceValue(value, "credential assignment"))
    .replace(provider, value => replaceValue(value, "provider token"));
  return { content: redact && cleaned !== text ? Buffer.from(cleaned) : content, findings: [...findings] };
}
