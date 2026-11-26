import path from "node:path";

const homeExpr = '{{ get . "agentHomeDir" | default .chezmoi.homeDir }}';
const openExpr = '{{"{{"}}';
const closeExpr = '{{"}}"}}';
const osExpr = "{{ .chezmoi.os }}";
const archExpr = "{{ .chezmoi.arch }}";
const defaultHome = "{{ .chezmoi.homeDir }}";
const quoteRegex = (s: string) => s.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
export const isBinary = (data: Buffer) => data.subarray(0, 8192).includes(0);

export function transformFileForSource(content: Buffer, rel: string, homeDir: string, portablePaths = true) {
  if (isBinary(content)) return { content, isTemplate: false };
  let text = content.toString("utf8");
  if (!Buffer.from(text).equals(content)) return { content, isTemplate: false };
  if (/\.(sh|bash|zsh)$/i.test(rel) || text.startsWith("#!/")) text = text.replace(/\r\n/g, "\n");
  const home = homeDir.replace(/[\\/]+$/, "");
  let isTemplate = false;
  if (portablePaths && home.length >= 4 && /\.(jsonc?|toml|ya?ml)$/i.test(path.basename(rel))) {
    const variants = [...new Set([home.replace(/\\/g, "\\\\"), home, home.replace(/\\/g, "/")])].sort((a,b) => b.length - a.length);
    const homes = new RegExp("(?:" + variants.map(quoteRegex).join("|") + ")(?=[/\\\\\"'\\s]|$)", "g");
    if (homes.test(text)) {
      homes.lastIndex = 0;
      // 一次处理原文中的路径与括号，避免再次转义刚插入的表达式。
      const tokens = new RegExp(homes.source + "|\\{\\{|\\}\\}", "g");
      text = text.replace(tokens, token => token === "{{" ? openExpr : token === "}}" ? closeExpr : homeExpr);
      isTemplate = true;
    }
  }
  return { content: Buffer.from(text), isTemplate };
}

/** 只接受本工具支持的表达式；原文转义的括号只展开一次。 */
export function renderTemplate(input: Buffer, home: string): Buffer {
  const expressions = new Map([[homeExpr, home], [defaultHome, home], [openExpr, "{{"], [closeExpr, "}}"],
    [osExpr, process.platform === "win32" ? "windows" : process.platform],
    [archExpr, process.arch === "x64" ? "amd64" : process.arch]]);
  const tokens = new RegExp([...expressions.keys()].map(quoteRegex).join("|") + "|\\{\\{", "g");
  return Buffer.from(input.toString("utf8").replace(tokens, token => {
    const result = expressions.get(token);
    if (result === undefined) throw new Error("Unsupported chezagent template expression");
    return result;
  }));
}
