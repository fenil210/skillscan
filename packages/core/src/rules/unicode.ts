import { findHiddenChars, revealHidden } from "../unicode.js";
import { indexToPosition } from "../span.js";
import type { Finding } from "../types.js";
import { makeFinding, type RuleContext } from "./helpers.js";

export function unicodeRule(ctx: RuleContext): Finding[] {
  const hidden = findHiddenChars(ctx.file.content);
  if (hidden.length === 0) return [];

  const findings: Finding[] = [];
  const grouped = new Map<number, typeof hidden>();
  for (const item of hidden) {
    const line = indexToPosition(ctx.file.content, item.index, ctx.starts).line;
    const list = grouped.get(line) ?? [];
    list.push(item);
    grouped.set(line, list);
  }

  for (const [line, items] of grouped) {
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const labels = [...new Set(items.map((i) => i.label))].join(", ");
    const lineStart = ctx.starts[line - 1] ?? 0;
    const lineEnd = (ctx.starts[line] ?? ctx.file.content.length + 1) - 1;
    const rawLine = ctx.file.content.slice(lineStart, Math.max(lineStart, lineEnd));
    findings.push(
      makeFinding(ctx, {
        ruleId: "hidden-unicode",
        severity: items.some((i) => ["RLO", "LRO", "RLE", "LRE", "RLI", "LRI", "FSI"].includes(i.label))
          ? "critical"
          : "high",
        category: "prompt-injection",
        title: "Hidden Unicode characters",
        message: `Line ${line} contains invisible or bidirectional characters (${labels}).`,
        exploit: "Zero-width and bidi characters can hide prompt-injection text from a human reviewer. The model still reads the surrounding instruction.",
        fix: "Delete the invisible characters and re-read the line. Treat unexpected bidi overrides as hostile until the original text is restored.",
        start: first.index,
        end: last.index + 1,
        evidence: revealHidden(rawLine),
      }),
    );
  }
  return findings;
}
