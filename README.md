# chezagent

[![Version](https://img.shields.io/badge/version-0.1.0-blue)](./package.json) [![Node.js](https://img.shields.io/badge/node-%E2%89%A518.18-43853d)](./package.json) [![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey)](./LICENSE) · [简体中文](./README.zh-CN.md)

Move your coding agents’ rules, skills and configuration to another machine in one `.chezagent.tar.gz` file. Both `chezagent` and `cza` run the same CLI on Windows, macOS and Linux.

## Pack all your agents

If you already have `cza`, open a terminal in the directory where you want to save the archive.

```sh
cza pack --redact-secrets
```

With no `--agents` filter, chezagent looks in the current user's home for every supported agent. It writes one file named `chezagent-bundle-YYYYMMDD-HHmmss.chezagent.tar.gz` in the current directory and prints its full path. Install the agents and any programs their tools invoke separately on the destination. [See which files each agent contributes.](#what-gets-collected)

To see what will go into the archive first, run `cza scan` for file counts and sizes by agent, or `cza scan --json` for individual home-relative paths and warnings. Scanning is read-only. The redaction option replaces recognized plaintext credentials in the exported files. The archive is unencrypted and detection is heuristic, so review the contents before sharing.

## Install the CLI from GitHub

Use Git, npm and Node.js 22 to build from source on each machine where you need the CLI. If you already have the checkout, start at `npm ci` in its root. The built CLI requires Node.js 18.18 or newer.

```sh
git clone https://github.com/LuckySweetRain/chezagent.git
cd chezagent
npm ci
npm run build
npm link
cza --version
cza doctor
```

`npm link` makes `cza` available from other directories. To run from the checkout, skip the linking step and use `node ./bin/chezagent.js doctor` after building. Replace `cza` with `node ./bin/chezagent.js` in any command you run from that directory. The `doctor` output shows the Node.js version, detected agents and whether native chezmoi is available. The CLI has a built-in renderer for machines without chezmoi.

## Restore on another machine

**On the source machine**, the following command packs all supported agents under a name you choose. If you already created a timestamped bundle, use its filename in the remaining steps.

```sh
cza pack --redact-secrets -o agents.chezagent.tar.gz
```

**On the destination**, install the CLI, copy the bundle over and open a terminal in the directory containing it. Check which files the archive contains and preview how they compare with your home directory.

```sh
cza inspect agents.chezagent.tar.gz
cza apply agents.chezagent.tar.gz --dry-run
```

`inspect` verifies the archive and lists its target paths. In the preview, `new` means the file will be created, `unchanged` means the contents already match, and `conflict` means the destination contains different bytes. Apply the bundle with `--conflict backup` to keep a copy of each conflicting local file.

```sh
cza apply agents.chezagent.tar.gz --conflict backup
```

After importing, sign in to agents that need an account and supply any credential values replaced by `[REDACTED]`. If you changed operating systems, check machine-specific tool commands and executable paths in the restored configuration.

### Try a restore in a separate directory

From the bundle directory, use a fresh folder for a trial import. The first command previews the files. The second writes them under `./test/results/restore-preview`, where you can open the resulting configuration.

```sh
cza apply agents.chezagent.tar.gz --target-home ./test/results/restore-preview --dry-run
cza apply agents.chezagent.tar.gz --target-home ./test/results/restore-preview --conflict skip
```

For the final restore, apply the original bundle again and omit `--target-home`. This renders portable home paths for your actual home directory.

### Select agents or add your own files

| Task | Command |
| --- | --- |
| List the files selected for Codex | `cza scan --agents codex --json` |
| Export just Codex and Claude Code | `cza pack --agents "codex,claude-code" --redact-secrets -o team.chezagent.tar.gz` |
| Preview just the Codex files in an all-agent bundle | `cza apply agents.chezagent.tar.gz --agents codex --dry-run` |

Quote comma-separated IDs so PowerShell also passes them as one argument. Keep the same filter when you run the actual import.

Suppose you also keep shared rules in `.config/team-agent/rules` under your home directory. Pack that directory alongside Codex, then preview both groups on the destination.

```sh
cza pack --agents codex --include .config/team-agent/rules --redact-secrets -o codex-team.chezagent.tar.gz
cza apply codex-team.chezagent.tar.gz --agents "codex,custom" --dry-run
```

Additional files outside the built-in list appear under the agent ID `custom` and retain their home-relative locations. An unfiltered import restores all groups. When importing with a filter, include `custom` to restore those additional files. To scan or pack just your explicit paths, use `--agents custom` with `--include`.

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

Use `cza <command> --help` for the options of one command. `--home` changes the root for discovery and all `--include` paths. `--target-home` changes the root for restored files. `--allow-sensitive` permits credential filenames in explicitly included custom paths. Secret warnings identify the file and category. A plain `cza pack` preserves recognized credentials in the files it collects.

### Conflicts

The default policy, `ask`, prompts for differing files. Press **d** for a unified text diff, **o** to overwrite, **s** to skip, **b** to back up and overwrite, **a** to overwrite all remaining conflicts, **n** to skip all remaining conflicts, or **q** to quit. Decisions are collected before any destination writes. Quitting at any prompt leaves the destination untouched. Matching bytes count as unchanged.

| Conflict policy | What happens when an existing file differs |
| --- | --- |
| `ask` (default) | Choose interactively for each conflict. |
| `skip` | Keep the existing file. Missing files still get installed. |
| `backup` | Save the old file alongside the new copy as `<name>.chezagent-bak-<timestamp>-<id>`, then install the incoming file. |
| `overwrite` or `-y` | Replace the existing file. |

For unattended imports, choose `skip`, `backup` or `overwrite`. A dry run reports planned changes and unresolved conflicts without creating the target directory. Once writing begins, an I/O failure can leave previously completed files in place.

### Common questions

| Symptom | What to check |
| --- | --- |
| An expected agent or file is missing. | Run `cza scan --json`. Check the reported home directory, the managed paths above and any warnings about links. A project-specific instruction file can be added with `--include` if it lives under the selected home. |
| Packing reports `EEXIST`. | Choose a new output filename or omit `-o` to get a timestamped name. Each export requires a fresh path. |
| I want to see the proposed changes to a file. | Run `cza apply` with the bundle filename in an interactive terminal. At the conflict prompt, enter `d` for a diff, then choose what to keep. |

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

If you already manage dotfiles with chezmoi, you can write selected files directly to its local source directory. Run `chezmoi diff` to review how those files compare with your home.

```sh
cza sync-chezmoi --agents "codex,cursor" --redact-secrets --dry-run
cza sync-chezmoi --agents "codex,cursor" --redact-secrets --conflict backup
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
