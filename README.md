# chezagent

[![Version](https://img.shields.io/badge/version-0.1.0-blue)](./package.json) [![Node.js](https://img.shields.io/badge/node-%E2%89%A518.18-43853d)](./package.json) [![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey)](./LICENSE) · [简体中文](./README.zh-CN.md)

Move your coding agents’ rules, skills and configuration to another machine in one `.chezagent.tar.gz` file. On the destination, inspect a conflict, view its diff, and decide whether to keep, replace or back up your local copy. Both `chezagent` and `cza` run the same CLI on Windows, macOS and Linux.

## Installation

The published CLI requires Node.js 18.18 or later. To build and test from this checkout, use Node.js 22 as in CI:

```sh
npm ci
npm run build
npm link
cza doctor
```

For a registry-published release, use `npm install --global chezagent@0.1.0`. To try the checkout without linking it, use `node ./bin/chezagent.js` after building. Native chezmoi is optional. The doctor command reports its version and prints an installation command for your OS.

## Move to a new machine

```sh
# On the source machine
cza scan
cza pack --agents codex,claude-code --redact-secrets -o team.chezagent.tar.gz

# Copy the bundle to the destination, then run
cza inspect team.chezagent.tar.gz
cza apply team.chezagent.tar.gz --dry-run
cza apply team.chezagent.tar.gz --conflict backup
```

Omit `--agents` to discover every supported agent. A bare `cza pack` creates `chezagent-bundle-YYYYMMDD-HHmmss.chezagent.tar.gz` in the current directory. Choose a fresh output name for each export.

## What gets collected

All paths are relative to the source home. Directories in the table are collected recursively.

| Agent ID | Root | Managed files and directories |
| --- | --- | --- |
| `antigravity` | `.gemini/` | `GEMINI.md`; `config/{rules,skills,plugins,mcp_config.json,skills.json,plugins.json}` |
| `codex` | `.codex/` | `config.toml`, `AGENTS.md`, `instructions.md`, `skills/`, `rules/` |
| `claude-code` | `.claude/` | `CLAUDE.md`, `settings.json`, `rules/`, `skills/`, `commands/`, `agents/` |
| `cursor` | `.cursor/` | `mcp.json`, `rules/`, `skills/`, `modes.json`, `cli-config.json` |
| `windsurf` | `.codeium/windsurf/` | `mcp_config.json`, `memories/global_rules.md`, `skills/` |
| `opencode` | `.config/opencode/` | `opencode.json`, `opencode.jsonc`, `AGENTS.md`, `skill/`, `skills/`, `command/`, `agent/` |
| `copilot` | `.copilot/` | `mcp-config.json`, `instructions.md` |
| `custom` | Your home | Additional relative paths passed with `--include` |

Caches, sessions, private local settings, logs, databases, dependency directories, VCS metadata and backups are excluded. Broken links, links leaving the home and directory cycles generate warnings. An allowed internal link contributes the file contents. New bundles store regular files.

## Command reference

| Command | Options |
| --- | --- |
| `scan` | `--home <path>`, `--agents <csv>`, `--include <paths...>`, `--allow-sensitive`, `--json` |
| `pack` / `export` | All scan options, `-o, --output <file>`, `--no-portable-paths`, `--redact-secrets` |
| `inspect <bundle>` | `--json` |
| `apply <bundle>` / `import <bundle>` | `--target-home <path>`, `--agents <csv>`, `--engine auto\|chezmoi\|builtin`, `--conflict ask\|overwrite\|skip\|backup`, `-y, --yes`, `--dry-run`, `--json` |
| `sync-chezmoi` | All scan options, `--source-dir <path>`, `--redact-secrets`, `--no-portable-paths`, `--conflict <policy>`, `-y, --yes`, `--dry-run` |
| `doctor` | `--home <path>`, `--json` |

`--include` adds explicitly named custom paths to a scan, including when built-in agents are filtered. `--allow-sensitive` permits credential filenames in these custom paths. Secret warnings identify the file and category. `--redact-secrets` replaces recognized values with `[REDACTED]`; configure fresh credentials on the destination. Detection is heuristic. Bundles and source trees contain plaintext, so review their contents before sharing.

### Conflicts

The default policy, `ask`, prompts for differing files. Press **d** for a unified text diff, **o** to overwrite, **s** to skip, **b** to back up and overwrite, **a** to overwrite all remaining conflicts, **n** to skip all remaining conflicts, or **q** to quit. Decisions are collected before any destination writes. Quitting at any prompt leaves the destination untouched. Matching bytes count as unchanged.

For unattended imports, set `--conflict skip`, `--conflict backup`, or `--conflict overwrite`. `-y` selects overwrite. The backup policy preserves the old bytes in a sibling file named `<name>.chezagent-bak-<timestamp>-<id>`. A dry run reports planned changes and unresolved conflicts without creating the target directory. Once writing begins, an I/O failure can leave previously completed files in place.

## Bundle and chezmoi integration

```mermaid
flowchart LR
  A[Agent files] --> B[Scan and transform]
  B --> C[Manifest and source tree]
  C --> D[PAX tar.gz]
  D --> E[Validate paths and hashes]
  E --> F[Native or built-in staging]
  F --> G[Compare and resolve conflicts]
  G --> H[Target home]
  B --> I[Sync to chezmoi source]
```

A bundle contains `manifest.json`, `source/.gitattributes` and one source file per manifest entry. The manifest records the source platform, architecture, hostname, agent IDs, target and source paths, flags, byte lengths and SHA-256 hashes of the packed source bytes. Inspect and apply validate the complete bundle, including when an import selects just one agent. SHA-256 checks integrity. Use a trusted source for configuration and executable skills. The uncompressed archive limit is 128 MiB.

Source names use chezmoi attributes such as `dot_`, `private_`, `executable_` and `.tmpl`. PAX records preserve long UTF-8 paths. Shell scripts use LF. Binary data stays byte-for-byte intact. In JSON, JSONC, TOML and YAML, matching source-home prefixes become `{{ get . "agentHomeDir" | default .chezmoi.homeDir }}`. Existing template delimiters stay literal. Only the matched home prefix is rewritten. Review OS-specific separators, commands and paths in the remainder of a setting when changing platforms.

The `empty_` attribute keeps zero-byte files present, and `.literal` preserves filenames that already end in `.tmpl` or `.literal`. [chezmoi source-state attributes](https://www.chezmoi.io/reference/source-state-attributes/)

`--engine auto` uses installed chezmoi with a temporary source, destination, config, cache and persistent state. The config supplies the requested target home. Without chezmoi, the built-in engine handles the supported home, OS, architecture and literal-brace expressions. A forced native engine reports installation or rendering failures.

To keep using your existing chezmoi workflow:

```sh
cza sync-chezmoi --agents codex,cursor --dry-run
cza sync-chezmoi --agents codex,cursor --conflict backup
chezmoi diff
```

Sync discovers the source directory with `chezmoi source-path` or uses `~/.local/share/chezmoi` when the CLI is unavailable. Override it with `--source-dir`. If an exported file becomes a template, sync treats the existing source file as a conflict. Source-directory backups have a leading dot so standalone chezmoi ignores them. The exported templates use the home directory supplied by standalone chezmoi.

## JavaScript API

```js
import { packBundle, inspectBundle, applyBundle } from "chezagent";

const file = "workspace.chezagent.tar.gz";
await packBundle(file, { agents: ["codex"], redactSecrets: true });
const { entries } = await inspectBundle(file);
console.log(entries.map(entry => entry.targetRelPath));
await applyBundle(file, { targetHomeDir: "/tmp/example-home", policy: "backup" });
```

`applyBundle` and `syncChezmoi` also accept a `promptAdapter` with async `choose(targetRelPath)` and `showDiff(diff)` for interactive frontends. TypeScript declarations ship with the package.

## Development

```sh
npm install
npm run typecheck
npm run build
npm test
```

The five suites under `test/` cover native and built-in migration, path and archive validation, scanning, source transformations and the packaged CLI. The interoperability test uses your system's `tar` to exchange long UTF-8 paths. Temporary fixtures belong in `test/results/`. Native migration runs locally when chezmoi is available and is required in the three-OS CI matrix.

[MIT license](./LICENSE)
