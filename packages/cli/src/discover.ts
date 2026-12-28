import { homedir } from "node:os";
import { join } from "node:path";
import { existsSync, readdirSync, statSync } from "node:fs";

export interface DiscoverOptions {
  home?: string;
  cwd?: string;
  platform?: NodeJS.Platform;
}

export function discoverLocalTargets(options: DiscoverOptions = {}): string[] {
  const home = options.home ?? homedir();
  const cwd = options.cwd ?? process.cwd();
  const platform = options.platform ?? process.platform;
  const candidates = [
    join(home, ".claude", "claude_desktop_config.json"),
    join(home, ".claude", "settings.json"),
    join(home, ".claude.json"),
    join(home, ".cursor", "mcp.json"),
    join(home, ".codex", "config.toml"),
    join(home, ".codeium", "windsurf", "mcp_config.json"),
    join(home, ".config", "Claude", "claude_desktop_config.json"),
    join(cwd, ".mcp.json"),
    join(cwd, ".cursor", "mcp.json"),
    join(cwd, "claude_desktop_config.json"),
    join(cwd, "SKILL.md"),
    join(cwd, "CLAUDE.md"),
    join(cwd, "AGENTS.md"),
    join(cwd, ".cursorrules"),
    join(cwd, ".windsurfrules"),
    join(cwd, ".github", "copilot-instructions.md"),
  ];

  if (platform === "darwin") {
    candidates.push(join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json"));
  }

  const dirs = [
    join(home, ".cursor", "skills"),
    join(home, ".claude", "skills"),
    join(home, ".codex", "skills"),
    join(cwd, ".cursor", "skills"),
    join(cwd, ".claude", "skills"),
    join(cwd, ".cursor", "rules"),
    join(cwd, "skills"),
  ];

  const found = new Set<string>();
  for (const path of candidates) {
    if (existsSync(path) && statSync(path).isFile()) found.add(path);
  }
  for (const dir of dirs) {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) continue;
    for (const file of walk(dir)) found.add(file);
  }
  return [...found].sort();
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}
