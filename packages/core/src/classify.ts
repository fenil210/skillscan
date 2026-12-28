import type { FileKind } from "./types.js";

function basename(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/");
  return parts[parts.length - 1] ?? path;
}

function normalize(path: string): string {
  return path.replace(/\\/g, "/");
}

export function classifyFile(path: string, content = ""): FileKind {
  const p = normalize(path);
  const base = basename(p);
  const lower = base.toLowerCase();

  if (lower === "skillscan.lock.json") return "lockfile";

  if (
    lower === "skill.md" ||
    lower.endsWith("skill.md") ||
    /(^|\/)skills\/.+\.md$/i.test(p)
  ) {
    return "skill";
  }

  if (
    lower === "claude.md" ||
    lower === "agents.md" ||
    lower === ".cursorrules" ||
    lower === "cursorrules" ||
    lower === ".windsurfrules" ||
    lower === "windsurfrules" ||
    lower === "copilot-instructions.md" ||
    /(^|\/)\.github\/copilot-instructions\.md$/i.test(p) ||
    /\.cursor\/rules\/.+\.mdc$/i.test(p) ||
    lower.endsWith(".mdc")
  ) {
    return "instruction";
  }

  if (
    lower === "claude_desktop_config.json" ||
    lower === ".mcp.json" ||
    lower === "mcp.json" ||
    lower.endsWith("mcp.json") ||
    lower === "mcp_config.json" ||
    /(^|\/)\.cursor\/mcp\.json$/i.test(p) ||
    /(^|\/)\.codex\/config\.toml$/i.test(p) ||
    lower === "config.toml" && /codex/i.test(p)
  ) {
    return "mcp-config";
  }

  if (
    lower === "plugin.json" ||
    /\.claude-plugin\/.+\.json$/i.test(p) ||
    /\.cursor-plugin\/.+\.json$/i.test(p) ||
    lower === "manifest.json" && /plugin/i.test(p)
  ) {
    return "plugin-manifest";
  }

  if (/\.(json)$/i.test(lower) && /"inputSchema"|"input_schema"/.test(content) && /"name"\s*:/.test(content)) {
    return "tool-schema";
  }

  if (/\.(ts|tsx|js|jsx|mjs|cjs|py|sh|bash|zsh)$/i.test(lower)) {
    if (
      /\b(server\.tool|registerTool|@mcp\.tool|McpServer|FastMCP|tools\/list)\b/.test(content) ||
      /modelcontextprotocol|mcp\.server/i.test(content)
    ) {
      return "mcp-source";
    }
    return "source";
  }

  if (/\.(md|markdown)$/i.test(lower) && /skill|mcp|tool/i.test(content.slice(0, 400))) {
    return "instruction";
  }

  return "unknown";
}

export function isInstructionSurface(kind: FileKind): boolean {
  return kind === "skill" || kind === "instruction" || kind === "mcp-source" || kind === "tool-schema" || kind === "plugin-manifest";
}

export function shouldScanFile(path: string): boolean {
  const p = path.replace(/\\/g, "/");
  if (/(^|\/)(node_modules|\.git|dist|build|coverage|vendor|\.wrangler)\//.test(p)) return false;
  const base = basename(p).toLowerCase();
  if (base === "skillscan.lock.json") return false;
  return (
    classifyFile(p) !== "unknown" ||
    /\.(md|mdc|json|toml|ts|tsx|js|jsx|mjs|cjs|py|sh|bash|zsh)$/i.test(base) ||
    base === ".cursorrules" ||
    base === ".windsurfrules" ||
    base === "copilot-instructions.md" ||
    base === "skill.md"
  );
}
