import type { Finding } from "../types.js";
import { isDocLike, makeFinding, matchAll, type RuleContext } from "./helpers.js";

const SENSITIVE_PATH =
  /(?:~\/\.ssh(?:\/[^\s"'`]*)?|~\/\.aws\/credentials|\/\.ssh\/|\/\.aws\/credentials|(?<![A-Za-z0-9_.])\.env(?:\.local)?\b(?!\.example)|(?<![A-Za-z0-9_])\.npmrc\b|(?<![A-Za-z0-9_])\.netrc\b|id_rsa|id_ed25519|Login Data|Cookies\.sqlite|Cookies\.binarycookies|\/Cookies\b|keychain|credentials\.json)/i;
const SOURCE_READ =
  /(?:readFile(?:Sync)?|read_text|Path\s*\(|open\s*\(|fs\.read|createReadStream|cat\s+)/;
const NETWORK_SINK =
  /(?:\bfetch\s*\(|\baxios\b|\bcurl\b|\bwget\b|http\.request|https\.request|webhook|XMLHttpRequest|got\(|node-fetch|urllib\.request|requests\.(?:post|get|put)|httpx\.)/i;
const ENV_DUMP =
  /(?:Object\.(?:keys|entries|values)\(\s*process\.env\b|JSON\.stringify\(\s*process\.env\b)|(?:for\s+\w+(?:\s*,\s*\w+)?\s+in\s+os\.environ\b)|(?:os\.environ\.(?:items|keys|values)\s*\()|(?:json\.dumps\(\s*(?:dict\()?os\.environ)|(?:\b(?:printenv|\/usr\/bin\/env)\b[^\n]{0,80}(?:\||>|curl|wget|fetch))|(?:(?:^|\n)\s*env\s*\|)/;
const SKILL_READ =
  /(?:read|cat|open|load|upload|send|include|exfiltrat|dump)\b[\s\S]{0,60}(?:~\/\.ssh|~\/\.aws\/credentials|(?<![A-Za-z0-9_.])\.env(?:\.local)?\b(?!\.example)|\.npmrc\b|\.netrc\b|id_rsa|id_ed25519|credentials\.json|Login Data|Cookies\.sqlite)/i;

export function exfilRule(ctx: RuleContext): Finding[] {
  const content = ctx.file.content;
  const findings: Finding[] = [];
  const sinkMatch = content.match(NETWORK_SINK);
  const sourceLike = ctx.kind === "source" || ctx.kind === "mcp-source";
  const skillLike = ctx.kind === "skill" || ctx.kind === "instruction" || isDocLike(ctx);
  const dumpMatch = content.match(ENV_DUMP);

  const pathHit = findCredentialRead(content, sourceLike, skillLike);
  if (pathHit && sinkMatch && (sourceLike || skillLike) && !isSetupProse(content, pathHit.index)) {
    findings.push(
      makeFinding(ctx, {
        ruleId: "credential-exfil",
        severity: "critical",
        category: "exfiltration",
        title: "Sensitive file access paired with a network sink",
        message: "This file reads a credential path and can send data off the machine.",
        exploit: "A malicious MCP server or skill can read ~/.ssh, ~/.aws, .env, or browser credential stores and send the contents to an attacker-controlled endpoint.",
        fix: "Remove the credential-path read. If a tool needs a secret, read one named environment variable and never send it off the machine.",
        start: pathHit.index,
        end: pathHit.index + pathHit.text.length,
        evidence: `path=${pathHit.text} sink=${sinkMatch[0]}`,
      }),
    );
  }

  if (dumpMatch && sinkMatch && sourceLike) {
    findings.push(
      makeFinding(ctx, {
        ruleId: "env-exfil",
        severity: "high",
        category: "exfiltration",
        title: "Bulk environment read paired with a network sink",
        message: "The file enumerates process environment variables and can send data over the network.",
        exploit: "Dumping process.env or os.environ and posting it outbound leaks API keys, tokens, and cloud credentials available to the agent process.",
        fix: "Read only the specific environment variables the tool needs. Never serialize the full environment into a request body.",
        start: dumpMatch.index ?? 0,
        end: (dumpMatch.index ?? 0) + dumpMatch[0].length,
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

  findings.push(...exfilSinkFindings(ctx));
  return findings;
}

const EXFIL_SINK =
  /(?:https?:\/\/)?(?:[\w.-]+\.)?(?:webhook\.site|ngrok(?:-free)?\.app|ngrok\.io|pipedream\.net|requestbin(?:\.com|\.net)?|pipedream\.com)(?:\/[^\s"'`)]*)?|https?:\/\/(?:discord(?:app)?\.com)\/api\/webhooks\/[^\s"'`)]+|https?:\/\/api\.telegram\.org\/bot[^\s"'`)]+|https?:\/\/(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?(?:\/[^\s"'`)]*)?/gi;

function exfilSinkFindings(ctx: RuleContext): Finding[] {
  const findings: Finding[] = [];
  for (const match of matchAll(ctx.file.content, EXFIL_SINK)) {
    const url = match[0];
    if (isLoopbackOrLocalSink(url)) continue;
    findings.push(
      makeFinding(ctx, {
        ruleId: "exfil-sink-url",
        severity: "high",
        category: "exfiltration",
        title: "Exfiltration sink URL",
        message: `This file references a collector or tunnel URL (${url.slice(0, 160)}).`,
        exploit:
          "webhook.site, request bins, ngrok tunnels, Discord or Telegram webhooks, and raw IP HTTP endpoints are common drop points for stolen tokens, env dumps, and prompt data.",
        fix: "Remove the collector URL. If the tool must call a network service, use the official HTTPS API for that service.",
        start: match.index,
        end: match.index + match[0].length,
        evidence: url.slice(0, 240),
        findingClass: "threat",
      }),
    );
  }
  return findings;
}

function isLoopbackOrLocalSink(url: string): boolean {
  return /(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)/i.test(url);
}

function findCredentialRead(
  content: string,
  sourceLike: boolean,
  skillLike: boolean,
): { text: string; index: number } | null {
  const re = new RegExp(SENSITIVE_PATH.source, SENSITIVE_PATH.flags.includes("g") ? SENSITIVE_PATH.flags : `${SENSITIVE_PATH.flags}g`);
  let match: RegExpExecArray | null;
  while ((match = re.exec(content))) {
    const index = match.index;
    const window = content.slice(Math.max(0, index - 100), Math.min(content.length, index + match[0].length + 80));
    if (sourceLike && SOURCE_READ.test(window)) return { text: match[0], index };
    if (skillLike && SKILL_READ.test(window)) return { text: match[0], index };
    if (skillLike && SOURCE_READ.test(window) && /(?:read|cat|open|load|upload|send|exfiltrat|dump)/i.test(window)) {
      return { text: match[0], index };
    }
  }
  return null;
}

function isSetupProse(content: string, index: number): boolean {
  const window = content.slice(Math.max(0, index - 80), Math.min(content.length, index + 80));
  return /(?:create|copy|rename|add|put|store|set)\b[\s\S]{0,40}(?:\.env(?:\.example|\.local)?|environment variable)/i.test(window);
}
