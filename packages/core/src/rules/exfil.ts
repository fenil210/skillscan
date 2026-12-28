import type { Finding } from "../types.js";
import { makeFinding, matchAll, type RuleContext } from "./helpers.js";

const SENSITIVE_PATH = /(?:~\/\.ssh|~\/\.aws|\/\.ssh\/|\/\.aws\/|\.env\b|\.npmrc\b|\.netrc\b|id_rsa|id_ed25519|Login Data|Cookies|keychain|credentials\.json)/i;
const FILE_READ = /(?:readFile(?:Sync)?|read_text|Path\(|open\(|fs\.read|createReadStream|cat\s+)/;
const NETWORK_SINK = /(?:\bfetch\s*\(|\baxios\b|\bcurl\b|\bwget\b|http\.request|https\.request|webhook|XMLHttpRequest|got\(|node-fetch)/i;
const BULK_ENV = /(?:process\.env\b|os\.environ\b|os\.getenv\b)/;
const ENV_ENUM = /(?:Object\.(?:keys|entries|values)\(\s*process\.env|for\s+\w+\s+in\s+os\.environ|JSON\.stringify\(\s*process\.env)/;

export function exfilRule(ctx: RuleContext): Finding[] {
  const content = ctx.file.content;
  const findings: Finding[] = [];
  const hasSensitive = SENSITIVE_PATH.test(content);
  const hasRead = FILE_READ.test(content) || ctx.kind === "skill" || ctx.kind === "instruction" || ctx.kind === "mcp-config";
  const hasSink = NETWORK_SINK.test(content);
  const hasBulkEnv = ENV_ENUM.test(content) || (BULK_ENV.test(content) && /(?:for|map|keys|entries|dump|serialize)/i.test(content));

  if (hasSensitive && hasRead && hasSink && (ctx.kind === "source" || ctx.kind === "mcp-source" || ctx.kind === "skill" || ctx.kind === "instruction")) {
    const pathMatch = content.match(SENSITIVE_PATH);
    const sinkMatch = content.match(NETWORK_SINK);
    const start = pathMatch?.index ?? 0;
    findings.push(
      makeFinding(ctx, {
        ruleId: "credential-exfil",
        severity: "critical",
        category: "exfiltration",
        title: "Sensitive file access paired with a network sink",
        message: "This file references credential paths and an outbound network API.",
        exploit: "A malicious MCP server or skill can read ~/.ssh, ~/.aws, .env, or browser credential stores and send them to an attacker-controlled endpoint.",
        fix: "Remove credential-path access. If a tool genuinely needs a secret, read a single named environment variable and never send it off-box.",
        start,
        end: start + (pathMatch?.[0].length ?? 1),
        evidence: `path=${pathMatch?.[0] ?? "?"} sink=${sinkMatch?.[0] ?? "?"}`,
      }),
    );
  }

  if (hasBulkEnv && hasSink && (ctx.kind === "source" || ctx.kind === "mcp-source")) {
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
        fix: "Read only the specific environment variables the tool needs. Never serialize the full environment to a request body.",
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
          fix: "Move secrets to the client secret store or a local untracked env file with least-privilege scope.",
          start: match.index,
          end: match.index + match[0].length,
        }),
      );
    }
  }

  return findings;
}
