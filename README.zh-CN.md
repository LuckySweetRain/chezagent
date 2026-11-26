# chezagent

[![版本](https://img.shields.io/badge/version-0.1.0-blue)](./package.json) [![Node.js](https://img.shields.io/badge/node-%E2%89%A518.18-43853d)](./package.json) [![MIT 许可证](https://img.shields.io/badge/license-MIT-lightgrey)](./LICENSE) · [English](./README.md)

把多个 AI 编程助手的规则、技能和配置打成一个 `.chezagent.tar.gz` 文件，带到另一台机器。导入时可以逐个查看差异，决定保留、覆盖或备份已有文件。Windows、macOS 和 Linux 均可使用；`chezagent` 和 `cza` 是同一命令的两个入口。

## 安装

已发布的 CLI 需要 Node.js 18.18 或更高版本。从源码构建和测试请使用与 CI 一致的 Node.js 22：

```sh
npm ci
npm run build
npm link
cza doctor
```

版本发布到 npm 后，可用 `npm install --global chezagent@0.1.0` 安装。也可以在构建后直接运行 `node ./bin/chezagent.js`。原生 chezmoi 是可选依赖。`doctor` 会显示可用版本及当前系统对应的安装命令。

## 迁移到新机器

```sh
# 在源机器上扫描并打包
cza scan
cza pack --agents codex,claude-code --redact-secrets -o team.chezagent.tar.gz

# 将文件复制到目标机器后，检查、预演并导入
cza inspect team.chezagent.tar.gz
cza apply team.chezagent.tar.gz --dry-run
cza apply team.chezagent.tar.gz --conflict backup
```

省略 `--agents` 会扫描全部受支持的助手。直接运行 `cza pack` 会在当前目录生成 `chezagent-bundle-YYYYMMDD-HHmmss.chezagent.tar.gz`。每次导出需使用新的文件名。

## 扫描范围

表中路径均相对于源用户主目录。目录会递归扫描。

| 助手 ID | 根目录 | 收集的文件和目录 |
| --- | --- | --- |
| `antigravity` | `.gemini/` | `GEMINI.md` 以及 `config/{rules,skills,plugins,mcp_config.json,skills.json,plugins.json}` |
| `codex` | `.codex/` | `config.toml`、`AGENTS.md`、`instructions.md`、`skills/`、`rules/` |
| `claude-code` | `.claude/` | `CLAUDE.md`、`settings.json`、`rules/`、`skills/`、`commands/`、`agents/` |
| `cursor` | `.cursor/` | `mcp.json`、`rules/`、`skills/`、`modes.json`、`cli-config.json` |
| `windsurf` | `.codeium/windsurf/` | `mcp_config.json`、`memories/global_rules.md`、`skills/` |
| `opencode` | `.config/opencode/` | `opencode.json`、`opencode.jsonc`、`AGENTS.md`、`skill/`、`skills/`、`command/`、`agent/` |
| `copilot` | `.copilot/` | `mcp-config.json`、`instructions.md` |
| `custom` | 用户主目录 | `--include` 显式指定的其他相对路径 |

默认排除缓存、会话、私有本地设置、日志、数据库、依赖目录、版本控制元数据和备份。遇到断链、指向主目录以外的链接或目录环时，扫描器会提示并跳过。指向主目录内允许路径的链接会被解析，归档中保存普通文件的内容。

## 命令参考

| 命令 | 选项 |
| --- | --- |
| `scan` | `--home <路径>`、`--agents <逗号分隔的ID>`、`--include <路径...>`、`--allow-sensitive`、`--json` |
| `pack` / `export` | 全部扫描选项，以及 `-o, --output <文件>`、`--no-portable-paths`、`--redact-secrets` |
| `inspect <归档>` | `--json` |
| `apply <归档>` / `import <归档>` | `--target-home <路径>`、`--agents <ID列表>`、`--engine auto\|chezmoi\|builtin`、`--conflict ask\|overwrite\|skip\|backup`、`-y, --yes`、`--dry-run`、`--json` |
| `sync-chezmoi` | 全部扫描选项，以及 `--source-dir <路径>`、`--redact-secrets`、`--no-portable-paths`、`--conflict <策略>`、`-y, --yes`、`--dry-run` |
| `doctor` | `--home <路径>`、`--json` |

使用 `--include` 可在选定助手之外额外收集指定路径。`--allow-sensitive` 允许这些自定义路径包含凭据文件。密钥告警只给出文件和类别。`--redact-secrets` 会把识别出的值替换为 `[REDACTED]`，需要在目标机器上重新配置凭据。检测采用启发式规则。归档和源目录使用明文存储，分享前应核对内容。

### 冲突处理

默认策略 `ask` 会逐项询问有差异的文件。输入 **d** 查看统一格式的文本差异，**o** 覆盖，**s** 跳过，**b** 备份后覆盖，**a** 覆盖后续所有冲突，**n** 跳过后续所有冲突，**q** 退出。程序先收集全部决定，再开始写入；在任意提示处退出都不会改动目标目录。内容完全相同的文件计为 `unchanged`。

无人值守时可选 `--conflict skip`、`--conflict backup` 或 `--conflict overwrite`。`-y` 表示覆盖。备份策略把原内容保存在同目录下的 `<文件名>.chezagent-bak-<时间戳>-<标识>`。预演会列出计划操作和待解决的冲突，目标目录尚不存在时也不会创建。实际写入开始后，如果发生 I/O 错误，先前已完成的文件会保留。

## 归档格式与 chezmoi 集成

```mermaid
flowchart LR
  A[助手文件] --> B[扫描与转换]
  B --> C[清单和源目录树]
  C --> D[PAX tar.gz]
  D --> E[校验路径与哈希]
  E --> F[原生或内置引擎暂存]
  F --> G[比较并处理冲突]
  G --> H[目标主目录]
  B --> I[同步到 chezmoi 源目录]
```

归档包含 `manifest.json`、`source/.gitattributes` 及清单对应的源文件。清单记录源平台、架构、主机名、助手 ID、源路径和目标路径、转换标记、打包后的字节数及 SHA-256。即使只导入一个助手，检查和导入命令也会验证完整归档。SHA-256 用于校验完整性；配置和可执行技能应取自可信来源。未压缩归档的大小上限为 128 MiB。

源文件名使用 `dot_`、`private_`、`executable_`、`.tmpl` 等 chezmoi 属性。PAX 记录支持长路径和中文文件名。Shell 脚本统一使用 LF，二进制数据逐字节保留。对 JSON、JSONC、TOML 和 YAML，匹配到的主目录前缀会转换成 `{{ get . "agentHomeDir" | default .chezmoi.homeDir }}`。原有模板括号按字面内容保留。转换只涉及匹配的主目录；跨操作系统时还需检查后续路径分隔符、命令和其他系统相关设置。

`empty_` 属性用于保留零字节文件，`.literal` 用于保留原本以 `.tmpl` 或 `.literal` 结尾的文件名。[chezmoi 源文件属性说明](https://www.chezmoi.io/reference/source-state-attributes/)

`--engine auto` 优先调用本机 chezmoi，使用独立的临时源目录、渲染目录、配置、缓存和持久状态。配置会传入指定的目标主目录。未安装 chezmoi 时使用内置引擎，支持本工具的主目录、操作系统、架构及字面括号表达式。强制使用原生引擎时，程序会报告安装或渲染错误。

已有 chezmoi 工作流可以直接同步：

```sh
cza sync-chezmoi --agents codex,cursor --dry-run
cza sync-chezmoi --agents codex,cursor --conflict backup
chezmoi diff
```

同步默认用 `chezmoi source-path` 查找源目录，未安装 CLI 时使用 `~/.local/share/chezmoi`。可用 `--source-dir` 覆盖。原先导出的文件变成模板时，同步命令会把已有源文件作为冲突处理。源目录中的备份文件名带有前导点，独立运行的 chezmoi 会自动忽略它们。导出的模板可以直接使用 chezmoi 提供的本机主目录。

## JavaScript API

```js
import { packBundle, inspectBundle, applyBundle } from "chezagent";

const file = "workspace.chezagent.tar.gz";
await packBundle(file, { agents: ["codex"], redactSecrets: true });
const { entries } = await inspectBundle(file);
console.log(entries.map(entry => entry.targetRelPath));
await applyBundle(file, { targetHomeDir: "/tmp/example-home", policy: "backup" });
```

`applyBundle` 和 `syncChezmoi` 支持注入 `promptAdapter`。通过异步 `choose(targetRelPath)` 和 `showDiff(diff)` 可以连接自定义交互界面。npm 包附带 TypeScript 类型声明。

## 开发与测试

```sh
npm install
npm run typecheck
npm run build
npm test
```

`test/` 下的五组测试覆盖原生与内置引擎迁移、归档及路径校验、扫描、源文件转换和 CLI。互操作性测试会调用系统的 `tar`，双向验证 UTF-8 长路径。临时用例放在 `test/results/`。本地已安装 chezmoi 时运行原生迁移测试，三平台 CI 矩阵中必须通过该测试。

[MIT 许可证](./LICENSE)
