import { snippetForSpan, spanFromIndex, lineStarts } from "../span.js";
import type { Category, FileKind, Finding, Severity, SourceFile } from "../types.js";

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

export function contextFor(file: SourceFile, kind: FileKind): RuleContext {
  return { file, kind, starts: lineStarts(file.content) };
}
