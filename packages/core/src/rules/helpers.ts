import { findingClassFor, remediationFor } from "../finding-class.js";
import { snippetForSpan, spanFromIndex, lineStarts } from "../span.js";
import type { Category, FileKind, Finding, FindingClass, Severity, SourceFile } from "../types.js";

export interface RuleContext {
  file: SourceFile;
  kind: FileKind;
  starts: number[];
}

export function makeFinding(
  ctx: RuleContext,
  partial: {
    ruleId: string;
    severity: Severity;
    category: Category;
    title: string;
    message: string;
    exploit: string;
    fix: string;
    start: number;
    end: number;
    evidence?: string;
    findingClass?: FindingClass;
    remediation?: string;
  },
): Finding {
  const span = spanFromIndex(ctx.file.content, partial.start, partial.end, ctx.starts);
  return {
    id: `${partial.ruleId}:${ctx.file.path}:${span.startLine}:${span.startColumn}`,
    ruleId: partial.ruleId,
    severity: partial.severity,
    category: partial.category,
    title: partial.title,
    message: partial.message,
    exploit: partial.exploit,
    fix: partial.fix,
    file: ctx.file.path,
    span,
    snippet: snippetForSpan(ctx.file.content, span),
    evidence: partial.evidence,
    findingClass: partial.findingClass ?? findingClassFor(partial.ruleId, ctx.file.path),
    remediation: partial.remediation ?? remediationFor(partial.ruleId, ctx.file.path, partial.evidence),
  };
}

export function matchAll(content: string, re: RegExp): RegExpExecArray[] {
  const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
  const copy = new RegExp(re.source, flags);
  const out: RegExpExecArray[] = [];
  let match: RegExpExecArray | null;
  while ((match = copy.exec(content))) {
    out.push(match);
    if (match[0].length === 0) copy.lastIndex += 1;
  }
  return out;
}

export function isCommentLine(line: string, kind: FileKind): boolean {
  const trimmed = line.trim();
  if (kind === "source" || kind === "mcp-source") {
    return trimmed.startsWith("//") || trimmed.startsWith("#") || trimmed.startsWith("*") || trimmed.startsWith("/*");
  }
  return false;
}

export function lineAt(content: string, index: number): string {
  const start = content.lastIndexOf("\n", Math.max(0, index - 1)) + 1;
  const end = content.indexOf("\n", index);
  return content.slice(start, end < 0 ? content.length : end);
}

export function isIndexInComment(content: string, index: number, kind: FileKind): boolean {
  const line = lineAt(content, index);
  if (isCommentLine(line, kind)) return true;
  if (kind !== "source" && kind !== "mcp-source") return false;
  const lineStart = content.lastIndexOf("\n", Math.max(0, index - 1)) + 1;
  const before = content.slice(lineStart, index);
  if (/(^|[^:])\/\//.test(before) || /(?:^|\s)#/.test(before)) return true;
  return false;
}

export function isSecurityDemoContext(content: string, index: number): boolean {
  const window = content.slice(Math.max(0, index - 280), Math.min(content.length, index + 280));
  return /(?:security[_-]?check|command-safety|malicious\s+(?:test|demo|example|input|payload|sample)|attack\s+sample|example\s+(?:attack|payload|input|malicious)|test\s+input|prompt[- ]injection\s+example|classifier\s+example)/i.test(
    window,
  );
}

export function isDocLike(ctx: RuleContext): boolean {
  if (ctx.kind === "skill" || ctx.kind === "instruction") return true;
  const base = ctx.file.path.replace(/\\/g, "/").split("/").pop()?.toLowerCase() ?? "";
  return base === "readme.md" || base === "skill.md" || /\.(?:md|markdown|mdc)$/.test(base);
}

export { isInstallDocPath } from "../finding-class.js";

export function contextFor(file: SourceFile, kind: FileKind): RuleContext {
  return { file, kind, starts: lineStarts(file.content) };
}
