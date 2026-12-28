import { findTagRuns } from "../unicode.js";
import type { Finding } from "../types.js";
import { makeFinding, type RuleContext } from "./helpers.js";

export function tagSmugglingRule(ctx: RuleContext): Finding[] {
  const runs = findTagRuns(ctx.file.content);
  if (runs.length === 0) return [];

  return runs.map((run) => {
    const hidden = run.decoded.trim();
    const decodedNote = hidden
      ? ` Hidden text decoded from U+E0000 tag characters: "${hidden.slice(0, 240)}".`
      : " Unicode tag characters are present with no printable ASCII payload.";
    return makeFinding(ctx, {
      ruleId: "unicode-tag-smuggling",
      severity: "critical",
      category: "prompt-injection",
      title: "Unicode tag-block smuggling",
      message: `Invisible Unicode tag characters (U+E0000 to U+E007F) hide text from a human reviewer.${decodedNote}`,
      exploit:
        "Tag characters are invisible in most editors. A model can still decode them (code point minus 0xE0000) and follow the hidden instruction.",
      fix: "Delete the tag characters. Keep only the visible instruction text, then re-read the file.",
      start: run.start,
      end: run.end,
      evidence: hidden || undefined,
      findingClass: "threat",
      remediation: "Delete the invisible Unicode tag characters and keep only the visible instruction text.",
    });
  });
}
