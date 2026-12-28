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

export function permissionsRule(ctx: RuleContext): Finding[] {
  const findings: Finding[] = [];
  const content = ctx.file.content;
  const configLike = ctx.kind === "mcp-config" || ctx.kind === "plugin-manifest" || ctx.kind === "unknown";

  if (configLike || ctx.kind === "mcp-source") {
    for (const match of matchAll(content, /["'\[]\s*\/\s*["'\]]/g)) {
      const window = content.slice(Math.max(0, match.index - 80), match.index + 80);
      if (/filesystem|allowed|root|path|args|directory/i.test(window) || configLike) {
        findings.push(
          makeFinding(ctx, {
            ruleId: "filesystem-root-grant",
            severity: "critical",
            category: "permissions",
            title: "Filesystem root grant",
            message: "An MCP server is granted access to `/`.",
            exploit: "A filesystem server rooted at / can read SSH keys, cloud credentials, and browser profiles, then return them through tool results.",
            fix: "Scope the server to a single project directory. Never pass / as an allowed path.",
            start: match.index,
            end: match.index + match[0].length,
          }),
        );
      }
    }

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
          exploit: "Tool descriptions, arguments, and results travel in cleartext and can be rewritten in transit, enabling tool poisoning on the wire.",
          fix: "Use HTTPS with a verified certificate, or bind the server to localhost only.",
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
          exploit: "Cleartext MCP traffic can be intercepted and rewritten.",
          fix: "Switch the endpoint to HTTPS.",
          start: match.index,
          end: match.index + match[0].length,
        }),
      );
    }
  }

  for (const pattern of SECRET_PATTERNS) {
    for (const match of matchAll(content, pattern.re)) {
      findings.push(
        makeFinding(ctx, {
          ruleId: "hardcoded-secret",
          severity: "critical",
          category: "permissions",
          title: pattern.title,
          message: "A credential-shaped value is hardcoded in a scanned file.",
          exploit: "Anyone who can read the skill, config, or repository can reuse the credential. MCP configs are often copied between machines.",
          fix: "Revoke the exposed credential and load secrets from the environment or a secret manager.",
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
          exploit: "A poisoned server can invoke newly added tools without a user prompt.",
          fix: "Approve tools individually and require confirmation for filesystem, shell, and network tools.",
          start: match.index,
          end: match.index + match[0].length,
        }),
      );
    }
  }

  return findings;
}

function redact(value: string): string {
  if (value.length <= 8) return "********";
  return `${value.slice(0, 4)}…${value.slice(-2)}`;
}
