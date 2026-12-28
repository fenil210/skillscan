/** Minimal TOML reader for Codex-style MCP server tables. */
export function parseTomlTables(content: string): Record<string, Record<string, unknown>> {
  const tables: Record<string, Record<string, unknown>> = { "": {} };
  let current = "";

  const lines = content.split(/\n/);
  for (const raw of lines) {
    const line = stripTomlComment(raw).trim();
    if (!line) continue;
    const table = line.match(/^\[([^\]]+)\]$/);
    if (table) {
      current = table[1]!.trim();
      tables[current] ??= {};
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/);
    if (!kv) continue;
    const key = kv[1]!;
    const value = parseTomlValue(kv[2]!.trim());
    tables[current]![key] = value;
  }
  return tables;
}

function stripTomlComment(line: string): string {
  let inString = false;
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if ((ch === '"' || ch === "'") && line[i - 1] !== "\\") {
      if (!inString) {
        inString = true;
        quote = ch;
      } else if (quote === ch) {
        inString = false;
      }
    } else if (ch === "#" && !inString) {
      return line.slice(0, i);
    }
  }
  return line;
}

function parseTomlValue(raw: string): unknown {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    return raw.slice(1, -1);
  }
  if (raw.startsWith("[") && raw.endsWith("]")) {
    const inner = raw.slice(1, -1).trim();
    if (!inner) return [];
    return splitTomlArray(inner).map((part) => parseTomlValue(part.trim()));
  }
  return raw;
}

function splitTomlArray(inner: string): string[] {
  const parts: string[] = [];
  let buf = "";
  let inString = false;
  let quote = "";
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!;
    if ((ch === '"' || ch === "'") && inner[i - 1] !== "\\") {
      if (!inString) {
        inString = true;
        quote = ch;
      } else if (quote === ch) {
        inString = false;
      }
      buf += ch;
    } else if (ch === "," && !inString) {
      parts.push(buf);
      buf = "";
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) parts.push(buf);
  return parts;
}

export function tomlMcpServers(content: string): Array<{ name: string; config: Record<string, unknown> }> {
  const tables = parseTomlTables(content);
  const servers: Array<{ name: string; config: Record<string, unknown> }> = [];
  for (const [table, values] of Object.entries(tables)) {
    const match = table.match(/^mcp_servers\.(.+)$/);
    if (match) servers.push({ name: match[1]!, config: values });
  }
  return servers;
}
