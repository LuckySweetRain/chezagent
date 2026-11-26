export const VERSION = "0.1.0";
export type Agent = "antigravity" | "codex" | "claude-code" | "cursor" | "windsurf" | "opencode" | "copilot" | "custom";
export type EngineMode = "auto" | "chezmoi" | "builtin";
export type ConflictPolicy = "ask" | "overwrite" | "skip" | "backup";

export interface ScanOptions {
  homeDir?: string;
  agents?: Agent[];
  include?: string[];
  allowSensitive?: boolean;
}

export interface ExportOptions extends ScanOptions {
  portablePaths?: boolean;
  redactSecrets?: boolean;
}

export interface ScannedFile {
  agent: Agent;
  targetRelPath: string;
  content: Buffer;
  executable: boolean;
  privateMode: boolean;
}

export interface ManifestEntry {
  agent: Agent;
  targetRelPath: string;
  sourceRelPath: string;
  size: number;
  sha256: string;
  isTemplate: boolean;
  executable: boolean;
  privateMode?: boolean;
}

export interface Manifest {
  schemaVersion: 1;
  tool: "chezagent";
  toolVersion: string;
  createdAt: string;
  sourcePlatform: string;
  sourceArch: string;
  sourceHostname: string;
  portablePaths: boolean;
  redactedSecrets: boolean;
  agents: Agent[];
  entries: ManifestEntry[];
}

export interface PromptAdapter {
  choose(targetRelPath: string): Promise<string>;
  showDiff(diff: string): void;
}

export interface ResolveOptions {
  policy?: ConflictPolicy;
  dryRun?: boolean;
  promptAdapter?: PromptAdapter;
  isInteractive?: boolean;
}

export interface ApplyOptions extends ResolveOptions {
  targetHomeDir?: string;
  agents?: Agent[];
  engineMode?: EngineMode;
}
