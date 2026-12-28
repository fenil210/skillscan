import type { Span } from "./types.js";

export function lineStarts(content: string): number[] {
  const starts = [0];
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

export function indexToPosition(content: string, index: number, starts = lineStarts(content)): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(index, content.length));
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if ((starts[mid] ?? 0) <= clamped) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: clamped - (starts[lo] ?? 0) + 1 };
}

export function spanFromIndex(content: string, start: number, end: number, starts = lineStarts(content)): Span {
  const a = indexToPosition(content, start, starts);
  const b = indexToPosition(content, Math.max(start, end), starts);
  return {
    startLine: a.line,
    startColumn: a.column,
    endLine: b.line,
    endColumn: b.column,
  };
}

export function snippetForSpan(content: string, span: Span, context = 0): string {
  const lines = content.split(/\n/);
  const from = Math.max(1, span.startLine - context);
  const to = Math.min(lines.length, span.endLine + context);
  return lines.slice(from - 1, to).join("\n");
}

export function lineText(content: string, line: number): string {
  return content.split(/\n/)[line - 1] ?? "";
}
