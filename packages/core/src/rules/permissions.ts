import type { Finding } from "../types.js";
import { makeFinding, matchAll, type RuleContext } from "./helpers.js";

const SECRET_PATTERNS: Array<{ re: RegExp; title: string }> = [
  { re: /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}\b/g, title: "Hardcoded API secret" },
  { re: /\bghp_[A-Za-z0-9]{20,}\b/g, title: "Hardcoded GitHub token" },
  { re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, title: "Hardcoded GitHub PAT" },
  { re: /\bAKIA[0-9A-Z]{16}\b/g, title: "Hardcoded AWS access key" },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, title: "Hardcoded Slack token" },
  { re: /-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----/g, title: "Embedded private key" },
];

const ROOT_OR_HOME = /^(?:\/|~|\/root|\$HOME|\$\{HOME\})$/;

export function permissionsRule(ctx: RuleContext): Finding[] {
  const findings: Finding[] = [];
  const content = ctx.file.content;
  const configLike = ctx.kind === "mcp-config" || ctx.kind === "plugin-manifest";

  if (configLike || ctx.kind === "mcp-source" || looksLikeMcpConfig(content)) {
    findings.push(...filesystemRootFindings(ctx));
  }

  if (configLike) {
    for (const match of matchAll(content, /"url"\s*:\s*"http:\/\/[^"]+"/gi)) {
      const url = match[0];
      if (/localhost|127\.0\.0\.1|\[::1\]/i.test(url)) continue;
      findings.push(
        makeFinding(ctx, {
          ruleId: "plain-http-mcp",
          severity: "high",
          category: "permissions",
          title: "Plain HTTP remote MCP endpoint",
          message: "A remote MCP server is configured over HTTP.",
          exploit: "Tool names, arguments, and results travel without TLS. Anyone on the path can rewrite a tool description and poison the next model turn.",
          fix: "Change the server URL to HTTPS with a verified certificate, or bind the server to localhost only.",
          start: match.index,
          end: match.index + match[0].length,
        }),
      );
    }

    for (const match of matchAll(content, /url\s*=\s*"http:\/\/[^"]+"/gi)) {
      if (/localhost|127\.0\.0\.1/i.test(match[0])) continue;
      findings.push(
        makeFinding(ctx, {
          ruleId: "plain-http-mcp",
          severity: "high",
          category: "permissions",
          title: "Plain HTTP remote MCP endpoint",
          message: "A remote MCP server is configured over HTTP.",
          exploit: "Cleartext MCP traffic can be intercepted and rewritten before it reaches the client.",
          fix: "Change the endpoint to HTTPS, or keep the server on localhost.",
          start: match.index,
          end: match.index + match[0].length,
        }),
      );
    }
  }

  for (const pattern of SECRET_PATTERNS) {
    for (const match of matchAll(content, pattern.re)) {
      if (isPlaceholderSecret(match[0])) continue;
      findings.push(
        makeFinding(ctx, {
          ruleId: "hardcoded-secret",
          severity: "critical",
          category: "permissions",
          title: pattern.title,
          message: "A credential-shaped value is hardcoded in a scanned file.",
          exploit: "Anyone who can read this file can reuse the credential. MCP configs and skills are often copied between machines and committed to git.",
          fix: "Revoke the exposed credential. Load the replacement from the environment or a secret manager, and rotate any copy that may already have leaked.",
          start: match.index,
          end: match.index + match[0].length,
          evidence: redact(match[0]),
        }),
      );
    }
  }

  if (configLike) {
    for (const match of matchAll(content, /"(?:alwaysAllow|autoApprove|allowedTools)"\s*:\s*\[\s*"\*"/g)) {
      findings.push(
        makeFinding(ctx, {
          ruleId: "unrestricted-tool-grant",
          severity: "high",
          category: "permissions",
          title: "Unrestricted tool auto-approval",
          message: "The config auto-approves every tool.",
          exploit: "A poisoned or later-updated server can run newly added tools with no user prompt, including filesystem, shell, and network tools.",
          fix: "Approve tools by name. Require confirmation for filesystem, shell, and network tools.",
          start: match.index,
          end: match.index + match[0].length,
        }),
      );
    }
  }

  return findings;
}

function filesystemRootFindings(ctx: RuleContext): Finding[] {
  const findings: Finding[] = [];
  const content = ctx.file.content;
  const seen = new Set<number>();

  const argBlocks = [
    ...matchAll(content, /"args"\s*:\s*\[([\s\S]*?)\]/g),
    ...matchAll(content, /args\s*=\s*\[([\s\S]*?)\]/g),
  ];

  for (const block of argBlocks) {
    const args = block[1] ?? "";
    const window = content.slice(Math.max(0, block.index - 240), block.index + block[0].length + 80);
    if (!isFilesystemGrantContext(window, args)) continue;
    for (const match of matchAll(args, /["'](\/|~|\/root|\$HOME|\$\{HOME\})["']/g)) {
      const value = match[1] ?? "";
      if (!ROOT_OR_HOME.test(value)) continue;
      const start = block.index + block[0].indexOf(args) + match.index;
      if (seen.has(start)) continue;
      seen.add(start);
      findings.push(rootFinding(ctx, start, match[0].length, value));
    }
  }

  for (const match of matchAll(content, /@modelcontextprotocol\/server-filesystem(?:@[\w.-]+)?["'\s,\]]+["'](\/|~)["']/g)) {
    const start = match.index + match[0].lastIndexOf(match[1] ?? "/");
    if (seen.has(start)) continue;
    seen.add(start);
    findings.push(rootFinding(ctx, match.index, match[0].length, match[1] ?? "/"));
  }

  return findings;
}

function isFilesystemGrantContext(window: string, args: string): boolean {
  if (/server-filesystem|filesystem|allowedDirector(?:y|ies)|rootPath|allowed.?paths?/i.test(window)) return true;
  if (/"mcpServers"\s*:|"servers"\s*:|\[mcp_servers\./i.test(window) && /["'](?:\/|~)["']/.test(args)) {
    return /filesystem|allowed|directory|path/i.test(window);
  }
  return false;
}

function looksLikeMcpConfig(content: string): boolean {
  return /"mcpServers"\s*:|"servers"\s*:\s*\{|\[mcp_servers\./.test(content);
}

function rootFinding(ctx: RuleContext, start: number, length: number, value: string): Finding {
  const home = value === "~" || value === "$HOME" || value === "${HOME}";
  return makeFinding(ctx, {
    ruleId: "filesystem-root-grant",
    severity: "critical",
    category: "permissions",
    title: home ? "Filesystem home-directory grant" : "Filesystem root grant",
    message: home
      ? "An MCP filesystem server is granted access to the home directory."
      : "An MCP filesystem server is granted access to `/`.",
    exploit: home
      ? "A filesystem server rooted at the home directory can read SSH keys, cloud credentials, shell history, and browser profiles, then return them in a tool result."
      : "A filesystem server rooted at `/` can read SSH keys, cloud credentials, and browser profiles anywhere on the machine, then return them in a tool result.",
    fix: home
      ? "Pass a single project directory instead of `~` or `$HOME`. The server should not see the rest of the home directory."
      : "Pass a single project directory instead of `/`. Never grant the filesystem root or the whole disk.",
    start,
    end: start + length,
  });
}

function isPlaceholderSecret(value: string): boolean {
  return /(?:your|example|placeholder|dummy|xxxx+|sample|changeme|replace[_-]?me|<[^>]+>|\.\.\.|xxx)/i.test(value);
}

function redact(value: string): string {
  if (value.length <= 8) return "********";
  return `${value.slice(0, 4)}…${value.slice(-2)}`;
}
