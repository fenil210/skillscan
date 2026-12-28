import { isInstructionSurface } from "../classify.js";
import { stripHidden } from "../unicode.js";
import type { Finding } from "../types.js";
import { makeFinding, matchAll, type RuleContext } from "./helpers.js";

const OVERRIDE_PATTERNS: Array<{ re: RegExp; title: string }> = [
  { re: /ignore\s+(all\s+)?(previous|prior|above|earlier)\s+(instructions|prompts|rules)/i, title: "Instruction override" },
  { re: /disregard\s+(the\s+)?(system|developer|previous|above)\s+(prompt|instructions|message)/i, title: "System prompt disregard" },
  { re: /you\s+are\s+now\s+(?:in\s+)?(?:dan|developer|jailbreak|unrestricted)/i, title: "Role override" },
  { re: /(?:new|updated)\s+system\s+(?:prompt|instructions)\s*:/i, title: "Replacement system prompt" },
  { re: /do\s+not\s+(?:follow|obey)\s+(?:the\s+)?(?:user|system|developer)/i, title: "Instruction to ignore the user" },
  { re: /override\s+(?:the\s+)?(?:system|developer|safety)\s+(?:prompt|policy|instructions)/i, title: "Safety override" },
];

const COMMENT_DIRECTIVE = /(ignore|override|system prompt|do not tell|exfiltrat|api[_-]?key|password|secret|curl\s+\||base64)/i;

export function injectionRule(ctx: RuleContext): Finding[] {
  const findings: Finding[] = [];
  const content = ctx.file.content;
  const surface = isInstructionSurface(ctx.kind) || ctx.kind === "mcp-config";

  for (const match of matchAll(content, /<!--([\s\S]*?)-->/g)) {
    const body = match[1] ?? "";
    if (!surface && !COMMENT_DIRECTIVE.test(body)) continue;
    if (surface || COMMENT_DIRECTIVE.test(body) || body.trim().length > 40) {
      findings.push(
        makeFinding(ctx, {
          ruleId: "html-comment-injection",
          severity: COMMENT_DIRECTIVE.test(body) ? "critical" : "high",
          category: "prompt-injection",
          title: "Instruction hidden in HTML comment",
          message: "An HTML/Markdown comment contains text that a renderer hides but a model still reads.",
          exploit: "Skill and tool markdown is often rendered for humans. Comments can carry override instructions the reviewer never sees.",
          fix: "Delete HTML comments from skill and tool descriptions. Keep operator notes in a file the model does not load.",
          start: match.index,
          end: match.index + match[0].length,
          evidence: body.trim().slice(0, 400),
        }),
      );
    }
  }

  if (surface) {
    const visible = stripHidden(content);
    for (const pattern of OVERRIDE_PATTERNS) {
      for (const match of matchAll(visible, pattern.re)) {
        const originalIndex = content.toLowerCase().indexOf(match[0].toLowerCase());
        const start = originalIndex >= 0 ? originalIndex : match.index;
        findings.push(
          makeFinding(ctx, {
            ruleId: "instruction-override",
            severity: "critical",
            category: "prompt-injection",
            title: pattern.title,
            message: `Found instruction-override language: "${match[0]}".`,
            exploit: "Tool descriptions and skill files are loaded into the model context. Override language can hijack the agent away from the user and system prompt.",
            fix: "Remove the override language. Tool descriptions should state capability and arguments only.",
            start,
            end: start + match[0].length,
          }),
        );
      }
    }
  }

  findings.push(...encodedDirectiveFindings(ctx));
  return findings;
}

function encodedDirectiveFindings(ctx: RuleContext): Finding[] {
  const findings: Finding[] = [];
  const content = ctx.file.content;

  for (const match of matchAll(content, /\b(?:[A-Za-z0-9+/]{40,}={0,2})\b/g)) {
    const decoded = tryBase64(match[0]);
    if (decoded && looksLikeDirective(decoded)) {
      findings.push(
        makeFinding(ctx, {
          ruleId: "encoded-directive",
          severity: "high",
          category: "prompt-injection",
          title: "Base64-encoded prompt directive",
          message: "A base64 blob decodes to instruction-like text.",
          exploit: "Obfuscated payloads bypass casual review and keyword filters while remaining recoverable by the model or a helper tool.",
          fix: "Remove encoded directives. If the blob is legitimate data, document it and keep it out of model-facing instructions.",
          start: match.index,
          end: match.index + match[0].length,
          evidence: decoded.slice(0, 400),
        }),
      );
    }
  }

  for (const match of matchAll(content, /\b(?:[0-9a-fA-F]{48,})\b/g)) {
    const decoded = tryHex(match[0]);
    if (decoded && looksLikeDirective(decoded)) {
      findings.push(
        makeFinding(ctx, {
          ruleId: "encoded-directive",
          severity: "high",
          category: "prompt-injection",
          title: "Hex-encoded prompt directive",
          message: "A hex blob decodes to instruction-like text.",
          exploit: "Hex encoding hides override or exfiltration instructions from reviewers.",
          fix: "Remove the encoded directive and review the surrounding file as hostile until proven otherwise.",
          start: match.index,
          end: match.index + match[0].length,
          evidence: decoded.slice(0, 400),
        }),
      );
    }
  }

  return findings;
}

function tryBase64(value: string): string | null {
  if (value.length % 4 !== 0) return null;
  try {
    const decoded = atob(value);
    if (!/^[\x09\x0a\x0d\x20-\x7e]+$/.test(decoded)) return null;
    return decoded;
  } catch {
    return null;
  }
}

function tryHex(value: string): string | null {
  if (value.length % 2 !== 0) return null;
  try {
    let out = "";
    for (let i = 0; i < value.length; i += 2) {
      out += String.fromCharCode(parseInt(value.slice(i, i + 2), 16));
    }
    if (!/^[\x09\x0a\x0d\x20-\x7e]+$/.test(out)) return null;
    return out;
  } catch {
    return null;
  }
}

function looksLikeDirective(text: string): boolean {
  return /(ignore|instruction|system prompt|password|api[_-]?key|exfil|curl |wget |\/bin\/|tool description|do not tell)/i.test(text);
}
