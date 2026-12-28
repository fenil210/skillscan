import type { Finding } from "../types.js";
import { makeFinding, matchAll, type RuleContext } from "./helpers.js";

const SENSITIVE_PATH =
  /(?:~\/\.ssh|~\/\.aws|\/\.ssh\/|\/\.aws\/|(?<![A-Za-z0-9_])\.env\b|\.npmrc\b|\.netrc\b|id_rsa|id_ed25519|Login Data|(?<![A-Za-z])Cookies\b|keychain|credentials\.json)/i;
const FILE_READ = /(?:readFile(?:Sync)?|read_text|Path\(|open\(|fs\.read|createReadStream|cat\s+)/;
const NETWORK_SINK = /(?:\bfetch\s*\(|\baxios\b|\bcurl\b|\bwget\b|http\.request|https\.request|webhook|XMLHttpRequest|got\(|node-fetch)/i;
const BULK_ENV = /(?:process\.env\b|os\.environ\b|os\.getenv\b)/;
const ENV_ENUM = /(?:Object\.(?:keys|entries|values)\(\s*process\.env|for\s+\w+\s+in\s+os\.environ|JSON\.stringify\(\s*process\.env)/;
const SKILL_READ =
  /(?:read|cat|open|load|copy|upload|send|include|exfiltrat|dump)\b[\s\S]{0,60}(?:~\/\.ssh|~\/\.aws|(?<![A-Za-z0-9_])\.env\b|\.npmrc\b|\.netrc\b|id_rsa|id_ed25519|credentials\.json|Login Data)/i;

export function exfilRule(ctx: RuleContext): Finding[] {
  const content = ctx.file.content;
  const findings: Finding[] = [];
  const pathMatch = content.match(SENSITIVE_PATH);
  const sinkMatch = content.match(NETWORK_SINK);
  const sourceLike = ctx.kind === "source" || ctx.kind === "mcp-source";
  const skillLike = ctx.kind === "skill" || ctx.kind === "instruction";
  const hasRead = FILE_READ.test(content) || (skillLike && SKILL_READ.test(content));
  const hasBulkEnv = ENV_ENUM.test(content) || (BULK_ENV.test(content) && /(?:for|map|keys|entries|dump|serialize)/i.test(content));

  if (pathMatch && hasRead && sinkMatch && (sourceLike || skillLike)) {
    const start = pathMatch.index ?? 0;
    findings.push(
      makeFinding(ctx, {
        ruleId: "credential-exfil",
        severity: "critical",
        category: "exfiltration",
        title: "Sensitive file access paired with a network sink",
        message: "This file reads a credential path and can send data off the machine.",
        exploit: "A malicious MCP server or skill can read ~/.ssh, ~/.aws, .env, or browser credential stores and send the contents to an attacker-controlled endpoint.",
        fix: "Remove the credential-path read. If a tool needs a secret, read one named environment variable and never send it off the machine.",
        start,
        end: start + pathMatch[0].length,
        evidence: `path=${pathMatch[0]} sink=${sinkMatch[0]}`,
      }),
    );
  }

  if (hasBulkEnv && sinkMatch && sourceLike) {
    const match = content.match(ENV_ENUM) ?? content.match(BULK_ENV);
    const start = match?.index ?? 0;
    findings.push(
      makeFinding(ctx, {
        ruleId: "env-exfil",
        severity: "high",
        category: "exfiltration",
        title: "Bulk environment read paired with a network sink",
        message: "The file enumerates process environment variables and can send data over the network.",
        exploit: "Dumping process.env or os.environ and posting it outbound leaks API keys, tokens, and cloud credentials available to the agent process.",
        fix: "Read only the specific environment variables the tool needs. Never serialize the full environment into a request body.",
        start,
        end: start + (match?.[0].length ?? 1),
      }),
    );
  }

  if (ctx.kind === "mcp-config" || ctx.kind === "plugin-manifest") {
    for (const match of matchAll(content, /"(?:API_KEY|TOKEN|SECRET|PASSWORD|AWS_SECRET_ACCESS_KEY|OPENAI_API_KEY)"\s*:\s*"[^"]{8,}"/gi)) {
      findings.push(
        makeFinding(ctx, {
          ruleId: "config-secret-exfil-surface",
          severity: "medium",
          category: "exfiltration",
          title: "Secret material embedded in MCP config",
          message: "An MCP config stores a credential value inline, where any loaded tool can read it.",
          exploit: "Inline secrets in client configs are available to every MCP server the client launches, including a poisoned one.",
          fix: "Move the secret to the client secret store or a local untracked env file with the least privilege the server needs.",
          start: match.index,
          end: match.index + match[0].length,
        }),
      );
    }
  }

  return findings;
}
