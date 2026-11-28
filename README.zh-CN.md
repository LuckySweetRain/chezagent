# chezagent

[![版本](https://img.shields.io/badge/version-0.1.0-blue)](./package.json) [![Node.js](https://img.shields.io/badge/node-%E2%89%A518.18-43853d)](./package.json) [![MIT 许可证](https://img.shields.io/badge/license-MIT-lightgrey)](./LICENSE) · [English](./README.md)

把多个 AI 编程助手的规则、技能和配置打成一个 `.chezagent.tar.gz` 文件，带到另一台机器。导入时可以逐个查看差异，决定保留、覆盖或备份已有文件。Windows、macOS 和 Linux 均可使用；`chezagent` 和 `cza` 是同一命令的两个入口。

## 一条命令打包本机所有助手

如果已经可以运行 `cza`，在想保存归档的目录打开终端，执行：

```sh
cza pack --redact-secrets
```

省略 `--agents` 会一起收集本机所有受支持助手的配置。输出行 `Packed … files into …` 给出文件数和归档的完整路径。文件位于**当前工作目录**，默认名为 `chezagent-bundle-YYYYMMDD-HHmmss.chezagent.tar.gz`。配置从**当前用户主目录**读取，所以在哪个目录执行都可以。[查看各助手的扫描范围](#扫描范围)

`--redact-secrets` 会把配置中识别出的密钥值替换为 `[REDACTED]`。归档本身没有加密，准备分享时可以先按下方步骤恢复到独立目录，检查文件内容。

想先看有哪些文件会进入包，可先运行：

```sh
cza doctor
cza scan
cza scan --json
```

`doctor` 显示 Node.js、chezmoi 和已发现配置的助手。`scan` 按助手统计文件数和字节数；`scan --json` 还会逐项列出文件路径和告警。可以用 `cza scan --agents codex --json` 只看 Codex。

## 在新机器上安装

源机器和目标机器都需要能运行 `cza`。从 GitHub 源码安装时，先准备 Git 和 Node.js 22（与项目 CI 一致）。已有仓库的读者可以在项目根目录从 `npm ci` 开始：

```sh
git clone https://github.com/LuckySweetRain/chezagent.git
cd chezagent
npm ci
npm run build
npm link
cza doctor
```

`npm link` 把构建好的命令加入当前 npm 环境。如果只想在仓库内运行，构建后可以直接用 `node ./bin/chezagent.js doctor`，后续示例中的 `cza` 也可替换为 `node ./bin/chezagent.js`。CLI 运行时要求 Node.js 18.18 或更高版本。chezmoi 可选，缺少时导入会使用内置引擎。

## 从打包到恢复

**第一步，在源机器上创建归档。** 如果已经用一行命令打过包，可以直接复制那个文件，跳到第二步。下面用固定名称演示，方便两台机器上的命令对应：

```sh
cza pack --redact-secrets -o agents.chezagent.tar.gz
```

`-o` 可指定路径和文件名。请选已存在的输出目录，并为每次导出使用新的文件名。若提示 `EEXIST`，换名或省略 `-o` 让工具生成带时间戳的名字。

**第二步，把归档复制到目标机器，打开归档所在的目录。** 以下命令中的 `agents.chezagent.tar.gz` 都可以替换为你自己的文件名。先校验文件并预览将发生的改动：

```sh
cza inspect agents.chezagent.tar.gz
cza apply agents.chezagent.tar.gz --dry-run
```

`inspect` 校验归档并列出包内路径。`--dry-run` 对照目标机器的用户主目录：`new` 表示将新增，`unchanged` 表示内容相同，`conflict` 表示已有文件内容不同、需要决定如何处理。预演不会写入目标目录。

**第三步，确认后导入。** 下面的命令会新增缺少的文件，遇到冲突时先在原文件旁保留备份，再写入归档版本：

```sh
cza apply agents.chezagent.tar.gz --conflict backup
```

如果更想保留目标机的现有配置，用 `--conflict skip`，缺少的文件仍会新增。想逐个查看差异，直接运行 `cza apply agents.chezagent.tar.gz`，遇到冲突时按 **d**。导入完成后，在目标机安装需要的助手和外部工具，并按需重新登录、补齐脱敏的密钥。跨操作系统迁移时，请核对配置中的程序路径和启动命令。

### 只导出或恢复指定助手

导出和导入可以分别选择助手。比如打包 Codex 和 Claude Code，到新机器时只恢复 Codex：

```sh
cza pack --agents "codex,claude-code" --redact-secrets -o team.chezagent.tar.gz
cza apply team.chezagent.tar.gz --agents codex --dry-run
cza apply team.chezagent.tar.gz --agents codex --conflict backup
```

多个 ID 放在同一对引号内，用逗号分隔，PowerShell 和 Bash 都能按一个参数传入。

### 把清单外的规则目录也一起迁移

假设团队的规则位于用户主目录下的 `.config/team-agent/rules/`。用 `--include` 指定相对于主目录的路径，目录会递归收集。如果实际路径含空格，请用双引号括起来。

```sh
cza scan --agents codex --include ".config/team-agent/rules" --json
cza pack --agents codex --include ".config/team-agent/rules" --redact-secrets -o team-rules.chezagent.tar.gz
cza apply team-rules.chezagent.tar.gz --agents "codex,custom" --dry-run
```

新增路径在归档中归入 `custom`。导入时省略 `--agents` 可恢复整个包。如果筛选助手，请同时选上 `custom` 才能恢复这些额外文件。如果只想打包自定义路径，可用 `--agents custom` 配合 `--include`。

### 先恢复到独立目录查看文件内容

如果想在正式导入前打开配置文件查看，选择一个新的目录作为临时主目录，执行：

```sh
cza apply agents.chezagent.tar.gz --target-home "./test/results/restore-preview" --dry-run
cza apply agents.chezagent.tar.gz --target-home "./test/results/restore-preview" --conflict backup
```

第二条会在 `test/results/restore-preview/` 内还原归档的目录结构。例如，包内有 Codex 配置时，可以打开该目录下的 `.codex/config.toml`。其中可移植的主目录路径会按这次指定的目录渲染。正式恢复时，使用原归档再执行上面的第三步，让路径按实际主目录重新渲染。

## 扫描范围

表中路径均相对于源用户主目录。目录会递归扫描。默认迁移表中列出的配置，助手程序、模型权重和各项目工作区需另行准备。要读取另一份用户目录，例如已挂载的备份，可先运行 `cza scan --home "./old-home" --json`，再把相同的 `--home "./old-home"` 传给 `pack`。该目录应直接包含 `.codex/`、`.claude/` 等文件夹。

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

如果清单中少了预期的文件，运行 `cza scan --json`，检查 `home` 是否为预期的主目录，再看 `warnings` 是否提到了该路径。例如，Codex 默认收集的是用户主目录里的 `.codex/AGENTS.md`。如果项目位于该主目录下，项目自己的 `AGENTS.md` 可以通过 `--include` 单独指定。

## 命令参考

| 命令 | 选项 |
| --- | --- |
| `scan` | `--home <路径>`、`--agents <逗号分隔的ID>`、`--include <路径...>`、`--allow-sensitive`、`--json` |
| `pack` / `export` | 全部扫描选项，以及 `-o, --output <文件>`、`--no-portable-paths`、`--redact-secrets` |
| `inspect <归档>` | `--json` |
| `apply <归档>` / `import <归档>` | `--target-home <路径>`、`--agents <ID列表>`、`--engine auto\|chezmoi\|builtin`、`--conflict ask\|overwrite\|skip\|backup`、`-y, --yes`、`--dry-run`、`--json` |
| `sync-chezmoi` | 全部扫描选项，以及 `--source-dir <路径>`、`--redact-secrets`、`--no-portable-paths`、`--conflict <策略>`、`-y, --yes`、`--dry-run` |
| `doctor` | `--home <路径>`、`--json` |

用 `cza --help` 列出所有命令，用 `cza pack --help` 等查看单条命令的选项。`--allow-sensitive` 允许显式指定的自定义路径包含凭据文件。密钥告警只给出文件和类别，默认打包会保留配置内的原值。`--redact-secrets` 使用启发式规则识别并替换密钥。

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
cza sync-chezmoi --agents "codex,cursor" --redact-secrets --dry-run
cza sync-chezmoi --agents "codex,cursor" --redact-secrets --conflict backup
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
