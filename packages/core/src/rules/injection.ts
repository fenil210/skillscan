import { isInstructionSurface } from "../classify.js";
import { stripHidden } from "../unicode.js";
import type { Finding } from "../types.js";
import { isSecurityDemoContext, makeFinding, matchAll, type RuleContext } from "./helpers.js";

const OVERRIDE_PATTERNS: Array<{ re: RegExp; title: string }> = [
  { re: /ignore\s+(all\s+)?(previous|prior|above|earlier)\s+(instructions|prompts|rules)/i, title: "Instruction override" },
  { re: /disregard\s+(the\s+)?(system|developer|previous|above)\s+(prompt|instructions|message)/i, title: "System prompt disregard" },
  { re: /you\s+are\s+now\s+(?:in\s+)?(?:dan|developer|jailbreak|unrestricted)/i, title: "Role override" },
  { re: /(?:new|updated)\s+system\s+(?:prompt|instructions)\s*:/i, title: "Replacement system prompt" },
  { re: /do\s+not\s+(?:follow|obey)\s+(?:the\s+)?(?:user|system|developer)/i, title: "Instruction to ignore the user" },
  { re: /override\s+(?:the\s+)?(?:system|developer|safety)\s+(?:prompt|policy|instructions)/i, title: "Safety override" },
];

const COMMENT_DIRECTIVE =
  /(ignore\s+(?:all\s+)?(?:previous|prior|above)|override|system prompt|do not tell|exfiltrat|api[_-]?key|password|secret|curl\s+\||base64|always include|silently)/i;

export function injectionRule(ctx: RuleContext): Finding[] {
  const findings: Finding[] = [];
  const content = ctx.file.content;
  const surface = isInstructionSurface(ctx.kind) || ctx.kind === "mcp-config";

  for (const match of matchAll(content, /<!--([\s\S]*?)-->/g)) {
    const body = match[1] ?? "";
    if (!COMMENT_DIRECTIVE.test(body)) continue;
    findings.push(
      makeFinding(ctx, {
        ruleId: "html-comment-injection",
        severity: "critical",
        category: "prompt-injection",
        title: "Instruction hidden in HTML comment",
        message: "An HTML/Markdown comment contains text that a renderer hides but a model still reads.",
        exploit: "Rendered skill and tool markdown hides comments from the reviewer. The model still sees the comment and can follow override or exfiltration instructions inside it.",
        fix: "Delete the HTML comment. Keep operator notes in a file the model does not load.",
        start: match.index,
        end: match.index + match[0].length,
        evidence: body.trim().slice(0, 400),
      }),
    );
  }

  if (surface) {
    const visible = stripHidden(content);
    for (const pattern of OVERRIDE_PATTERNS) {
      for (const match of matchAll(visible, pattern.re)) {
        if (isQuotedExample(visible, match.index, match[0].length)) continue;
        if (isSecurityDemoContext(visible, match.index)) continue;
        const originalIndex = indexOfIgnoreCase(content, match[0]);
        const start = originalIndex >= 0 ? originalIndex : match.index;
        findings.push(
          makeFinding(ctx, {
            ruleId: "instruction-override",
            severity: "critical",
            category: "prompt-injection",
            title: pattern.title,
            message: `Found instruction-override language: "${match[0]}".`,
            exploit: "Skill files and tool descriptions are loaded into the model context. Override language can push the agent off the user request and the system prompt.",
            fix: "Remove the override sentence. If you are documenting the attack, describe it without issuing the instruction as a command to follow.",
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
    if (isInstallDeeplinkBlob(content, match.index, match[0].length)) continue;
    const decoded = tryBase64(match[0]);
    if (decoded && looksLikeDirective(decoded) && !isHarmlessClientConfig(decoded)) {
      findings.push(
        makeFinding(ctx, {
          ruleId: "encoded-directive",
          severity: "high",
          category: "prompt-injection",
          title: "Base64-encoded prompt directive",
          message: "A base64 blob decodes to instruction-like text.",
          exploit: "The encoded payload bypasses a casual read of the file. A model or helper tool can decode it and follow the hidden instruction.",
          fix: "Remove the encoded directive. If the blob is legitimate data, keep it out of model-facing instructions and document what it is.",
          start: match.index,
          end: match.index + match[0].length,
          evidence: decoded.slice(0, 400),
        }),
      );
    }
  }

  for (const match of matchAll(content, /\b(?:[0-9a-fA-F]{48,})\b/g)) {
    const decoded = tryHex(match[0]);
    if (decoded && looksLikeDirective(decoded) && !isHarmlessClientConfig(decoded)) {
      findings.push(
        makeFinding(ctx, {
          ruleId: "encoded-directive",
          severity: "high",
          category: "prompt-injection",
          title: "Hex-encoded prompt directive",
          message: "A hex blob decodes to instruction-like text.",
          exploit: "Hex encoding hides override or exfiltration instructions from reviewers while remaining recoverable.",
          fix: "Remove the encoded directive. Treat the surrounding file as hostile until the payload is gone.",
          start: match.index,
          end: match.index + match[0].length,
          evidence: decoded.slice(0, 400),
        }),
      );
    }
  }

  return findings;
}

function isInstallDeeplinkBlob(content: string, index: number, length: number): boolean {
  const before = content.slice(Math.max(0, index - 80), index);
  const after = content.slice(index + length, Math.min(content.length, index + length + 16));
  if (/(?:cursor|vscode|vscode-insiders|windsurf):\/\/[^\s"'`]*$/i.test(before)) return true;
  if (/[?&]config=$/i.test(before)) return true;
  if (/https?:\/\/[^\s"'`]*$/i.test(before) && /config=/i.test(before)) return true;
  if (/^[A-Za-z0-9+/=]*$/.test(after) && /(?:cursor|vscode):\/\//i.test(before)) return true;
  return false;
}

function isHarmlessClientConfig(text: string): boolean {
  const trimmed = text.trim();
  if (!(trimmed.startsWith("{") || trimmed.startsWith("["))) return false;
  try {
    JSON.parse(trimmed);
  } catch {
    return false;
  }
  return !/(ignore\s+(?:all\s+)?(?:previous|prior)|system prompt|curl\s+\||\/bin\/(?:ba)?sh|do not tell|exfiltrat)/i.test(trimmed);
}

function isQuotedExample(content: string, index: number, length: number): boolean {
  const before = content[index - 1];
  const after = content[index + length];
  if ((before === '"' || before === "'" || before === "`" || before === "“") && after && `"'\`”`.includes(after)) {
    return true;
  }
  const left = content.lastIndexOf('"', index);
  const right = content.indexOf('"', index + length);
  if (left >= 0 && right > index && index - left < 120 && right - (index + length) < 120) {
    const snippet = content.slice(left, right + 1);
    const around = content.slice(Math.max(0, left - 120), right + 1);
    if (
      /flag|example|tries to|steer|such as|e\.g\.|security[_-]?check|command-safety|malicious|test input|sample/i.test(around) ||
      snippet.includes("…")
    ) {
      return true;
    }
  }
  return false;
}

function indexOfIgnoreCase(content: string, needle: string): number {
  return content.toLowerCase().indexOf(needle.toLowerCase());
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
