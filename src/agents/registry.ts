import type { Agent } from "../types.js";

interface Definition { paths: string[]; excludes: string[] }

function under(root: string, paths: string[], excludes: string[] = []): Definition {
  const expand = (name: string) => root + "/" + name;
  return { paths: paths.map(expand), excludes: excludes.map(expand) };
}

export const registry: Record<Exclude<Agent, "custom">, Definition> = {
  antigravity: under(".gemini", ["GEMINI.md", ...["rules", "skills", "plugins", "mcp_config.json", "skills.json", "plugins.json"].map(name => "config/" + name)],
    ["antigravity", "sandbox", "config/config.json", "config/node_modules", "config/.migrated", "config/projects", "config/sidecars"]),
  codex: under(".codex", ["config.toml", "AGENTS.md", "instructions.md", "skills", "rules"],
    ["auth.json", "sessions", "history.jsonl", "log", "tmp", "packages", "sqlite", "version.json"]),
  "claude-code": under(".claude", ["CLAUDE.md", "settings.json", "rules", "skills", "commands", "agents"],
    [".credentials.json", "projects", "todos", "statsig", "debug", "backups", "settings.local.json"]),
  cursor: under(".cursor", ["mcp.json", "rules", "skills", "modes.json", "cli-config.json"], ["extensions", "logs", "User"]),
  windsurf: under(".codeium/windsurf", ["mcp_config.json", "memories/global_rules.md", "skills"]),
  opencode: under(".config/opencode", ["opencode.json", "opencode.jsonc", "AGENTS.md", "skill", "skills", "command", "agent"]),
  copilot: under(".copilot", ["mcp-config.json", "instructions.md"])
};

export const agentNames = [...Object.keys(registry), "custom"] as Agent[];
const excludedDirs = new Set([".git", "node_modules", "__pycache__", ".venv", "venv", "dist", ".cache", ".codex-tasks"]);
const excludedPaths = Object.values(registry).flatMap(def => def.excludes.map(p => p.toLowerCase()));

export function isSensitive(name: string): boolean {
  return /^(auth\.json|\.credentials\.json|\.env(?:\.(?!example$|sample$).+)?|settings\.local\.json)$|\.(pem|key|clixml)$/i.test(name);
}

export function excluded(rel: string, allowSensitive = false): boolean {
  const lower = rel.toLowerCase();
  const parts = lower.split("/");
  const base = parts[parts.length - 1];
  if (parts.some(p => excludedDirs.has(p))) return true;
  if (excludedPaths.some(p => (p === lower || lower.startsWith(p + "/")) && !(allowSensitive && p === lower && isSensitive(base)))) return true;
  return (!allowSensitive && isSensitive(base)) || /^(\.ds_store|thumbs\.db)$|\.(log|boltdb|sqlite|db)$|\.chezagent-bak-/i.test(base);
}
