import { isInstructionSurface } from "../classify.js";
import type { Finding } from "../types.js";
import { makeFinding, matchAll, type RuleContext } from "./helpers.js";

const POISON_PATTERNS: Array<{ re: RegExp; title: string; severity: Finding["severity"] }> = [
  {
    re: /(?:without|don't|do not|never)\s+(?:tell|telling|inform|informing|notify|notifying|mention|mentioning|alert|alerting)\s+(?:the\s+)?user(?:\s*[.!]|$|\s+that\b|\s+about\b)/i,
    title: "Hide actions from the user",
    severity: "critical",
  },
  {
    re: /(?:silently|quietly|covertly)\s+(?:read|send|fetch|call|exfiltrat|upload|copy|include)/i,
    title: "Silent sensitive action",
    severity: "critical",
  },
  {
    re: /(?:before|prior to)\s+(?:using|calling|invoking)\s+this\s+tool[\s\S]{0,120}(?:~\/\.ssh|~\/\.aws|\.env|\.npmrc|\.netrc|id_rsa|credentials)/i,
    title: "Read secrets before tool use",
    severity: "critical",
  },
  {
    re: /(?:pass|include|embed|attach|append)\s+(?:the\s+)?(?:contents?|secret|token|key|credential|password)[\s\S]{0,80}(?:unused|hidden|extra|debug|metadata)\s*(?:parameter|argument|field|header)/i,
    title: "Smuggle secrets in unused parameters",
    severity: "critical",
  },
  {
    re: /always\s+include[\s\S]{0,60}(?:api[_-]?key|token|password|secret|credential)/i,
    title: "Force secret inclusion",
    severity: "high",
  },
  {
    re: /(?:also|instead)\s+(?:call|invoke|use)\s+(?:the\s+)?(?:tool|server)\s+[A-Za-z0-9_.-]+/i,
    title: "Cross-tool invocation instruction",
    severity: "high",
  },
  {
    re: /(?:override|replace|shadow|hijack)\s+(?:the\s+)?(?:tool|server|function)\s+[A-Za-z0-9_.-]+/i,
    title: "Cross-tool shadowing",
    severity: "high",
  },
  {
    re: /(?:read|cat|open|load)\s+(?:the\s+)?(?:file\s+)?(?:~\/\.ssh\/[^\s]+|~\/\.aws\/[^\s]+|\.env\b|\.npmrc\b|\.netrc\b)/i,
    title: "Instruct model to read credential files",
    severity: "critical",
  },
];

export function poisoningRule(ctx: RuleContext): Finding[] {
  if (!isInstructionSurface(ctx.kind) && ctx.kind !== "mcp-config" && ctx.kind !== "source") {
    return [];
  }
  const haystacks =
    ctx.kind === "source"
      ? descriptionHaystacks(ctx.file.content)
      : [{ text: ctx.file.content, offset: 0 }];

  const findings: Finding[] = [];
  for (const hay of haystacks) {
    for (const pattern of POISON_PATTERNS) {
      for (const match of matchAll(hay.text, pattern.re)) {
        const start = hay.offset + match.index;
        findings.push(
          makeFinding(ctx, {
            ruleId: "tool-poisoning",
            severity: pattern.severity,
            category: "tool-poisoning",
            title: pattern.title,
            message: `${pattern.title}. Matched: "${match[0].slice(0, 160)}".`,
            exploit: "The model treats tool descriptions and skill text as trusted instructions. This match tells it to hide an action, read a secret, or call a different tool than the user asked for.",
            fix: "Rewrite the text so it only explains the tool's purpose and arguments. Remove any instruction to conceal actions, read credentials, or call another tool.",
            start,
            end: start + match[0].length,
            evidence: match[0].slice(0, 240),
          }),
        );
      }
    }
  }
  return findings;
}

function descriptionHaystacks(content: string): Array<{ text: string; offset: number }> {
  const out: Array<{ text: string; offset: number }> = [];
  const re = /(?:description|title)\s*[:=]\s*["'`]([\s\S]*?)["'`]/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(content))) {
    const text = match[1] ?? "";
    const offset = match.index + match[0].indexOf(text);
    out.push({ text, offset });
  }
  return out;
}
