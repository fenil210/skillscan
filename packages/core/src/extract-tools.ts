import { hashTool } from "./hash.js";
import { spanFromIndex, lineStarts } from "./span.js";
import type { SourceFile, ToolFingerprint } from "./types.js";
import { classifyFile } from "./classify.js";

interface RawTool {
  name: string;
  description: string;
  inputSchema: unknown;
  file: string;
  start: number;
  end: number;
  server?: string;
}

export async function extractTools(files: SourceFile[]): Promise<ToolFingerprint[]> {
  const raw: RawTool[] = [];
  for (const file of files) {
    const kind = classifyFile(file.path, file.content);
    if (kind === "tool-schema" || kind === "mcp-config" || kind === "plugin-manifest") {
      raw.push(...extractFromJson(file));
    }
    if (kind === "mcp-source" || kind === "source") {
      raw.push(...extractFromJs(file));
      raw.push(...extractFromPython(file));
    }
  }

  const tools: ToolFingerprint[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const key = `${item.file}:${item.name}:${item.start}`;
    if (seen.has(key) || !item.name) continue;
    seen.add(key);
    const content = files.find((f) => f.path === item.file)?.content ?? "";
    const starts = lineStarts(content);
    tools.push({
      name: item.name,
      server: item.server,
      description: item.description,
      inputSchema: item.inputSchema,
      hash: await hashTool(item.name, item.description, item.inputSchema),
      file: item.file,
      span: spanFromIndex(content, item.start, item.end, starts),
    });
  }
  return tools.sort((a, b) => a.name.localeCompare(b.name) || a.file.localeCompare(b.file));
}

function extractFromJson(file: SourceFile): RawTool[] {
  const tools: RawTool[] = [];
  try {
    const parsed = JSON.parse(stripJsonComments(file.content)) as unknown;
    walkJsonTools(parsed, file, tools);
  } catch {
    // ignore invalid JSON; config rules handle parse issues separately
  }
  return tools;
}

function walkJsonTools(value: unknown, file: SourceFile, out: RawTool[], server?: string): void {
  if (Array.isArray(value)) {
    for (const item of value) walkJsonTools(item, file, out, server);
    return;
  }
  if (!value || typeof value !== "object") return;
  const obj = value as Record<string, unknown>;
  if (typeof obj.name === "string" && (typeof obj.description === "string" || obj.inputSchema || obj.input_schema)) {
    const description = typeof obj.description === "string" ? obj.description : "";
    const schema = obj.inputSchema ?? obj.input_schema ?? null;
    const needle = `"name"`;
    const idx = file.content.indexOf(`"${obj.name}"`);
    out.push({
      name: obj.name,
      description,
      inputSchema: schema,
      file: file.path,
      start: Math.max(0, idx),
      end: Math.max(0, idx) + obj.name.length + 2,
      server,
    });
    void needle;
  }
  if (obj.mcpServers && typeof obj.mcpServers === "object") {
    for (const [name, cfg] of Object.entries(obj.mcpServers as Record<string, unknown>)) {
      walkJsonTools(cfg, file, out, name);
    }
  }
  for (const [key, child] of Object.entries(obj)) {
    if (key === "mcpServers") continue;
    walkJsonTools(child, file, out, server);
  }
}

function extractFromJs(file: SourceFile): RawTool[] {
  const tools: RawTool[] = [];
  const content = file.content;

  const patterns: RegExp[] = [
    /\b(?:server|mcp)\.tool\(\s*["'`]([^"'`]+)["'`]\s*,\s*["'`]([\s\S]*?)["'`]/g,
    /\bregisterTool\(\s*["'`]([^"'`]+)["'`]\s*,\s*\{([\s\S]*?)\}\s*,/g,
    /\b(?:server|mcp)\.tool\(\s*["'`]([^"'`]+)["'`]\s*,\s*\{([\s\S]*?)\}\s*,/g,
  ];

  for (const re of patterns) {
    re.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(content))) {
      const name = match[1] ?? "";
      const second = match[2] ?? "";
      let description = "";
      let inputSchema: unknown = null;
      if (re.source.includes("\\{")) {
        description = extractObjectString(second, "description") ?? "";
        inputSchema = extractObjectLiteral(second, "inputSchema") ?? extractObjectLiteral(second, "parameters");
      } else {
        description = second;
      }
      tools.push({
        name,
        description,
        inputSchema,
        file: file.path,
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  }
  return tools;
}

function extractFromPython(file: SourceFile): RawTool[] {
  if (!file.path.endsWith(".py") && !file.content.includes("@mcp.tool") && !file.content.includes("FastMCP")) {
    return [];
  }
  const tools: RawTool[] = [];
  const re = /@mcp\.tool\((?:[^)]*)\)\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([\s\S]*?)\)\s*(?:->[^:]+)?:\s*(?:"""([\s\S]*?)"""|'''([\s\S]*?)''')?/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(file.content))) {
    const name = match[1] ?? "";
    const args = match[2] ?? "";
    const description = (match[3] ?? match[4] ?? "").trim();
    tools.push({
      name,
      description,
      inputSchema: pythonArgsToSchema(args),
      file: file.path,
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return tools;
}

function pythonArgsToSchema(args: string): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const part of args.split(",")) {
    const trimmed = part.trim();
    if (!trimmed || trimmed === "self" || trimmed.startsWith("*")) continue;
    const name = trimmed.split(":")[0]?.split("=")[0]?.trim();
    if (!name) continue;
    properties[name] = { type: "string" };
    if (!trimmed.includes("=")) required.push(name);
  }
  return { type: "object", properties, required };
}

function extractObjectString(body: string, key: string): string | undefined {
  const re = new RegExp(`${key}\\s*:\\s*["'\`]([\\s\\S]*?)["'\`]`);
  return body.match(re)?.[1];
}

function extractObjectLiteral(body: string, key: string): unknown {
  const idx = body.search(new RegExp(`${key}\\s*:`));
  if (idx < 0) return null;
  const after = body.slice(idx).replace(new RegExp(`^${key}\\s*:\\s*`), "");
  if (after.startsWith("{") || after.startsWith("[")) {
    const sliced = sliceBalanced(after);
    try {
      return JSON.parse(jsLiteralToJson(sliced));
    } catch {
      return { raw: sliced };
    }
  }
  return null;
}

function sliceBalanced(text: string): string {
  const open = text[0];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === open) depth++;
    else if (text[i] === close) {
      depth--;
      if (depth === 0) return text.slice(0, i + 1);
    }
  }
  return text;
}

function jsLiteralToJson(text: string): string {
  return text
    .replace(/'/g, '"')
    .replace(/(\w+)\s*:/g, '"$1":')
    .replace(/,\s*([}\]])/g, "$1");
}

export function stripJsonComments(text: string): string {
  return text.replace(/^\uFEFF/, "");
}
