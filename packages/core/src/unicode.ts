export interface HiddenChar {
  index: number;
  codePoint: number;
  name: string;
  label: string;
}

const ALWAYS_HIDDEN: Record<number, { name: string; label: string }> = {
  0x00ad: { name: "SOFT HYPHEN", label: "SHY" },
  0x034f: { name: "COMBINING GRAPHEME JOINER", label: "CGJ" },
  0x061c: { name: "ARABIC LETTER MARK", label: "ALM" },
  0x180e: { name: "MONGOLIAN VOWEL SEPARATOR", label: "MVS" },
  0x200b: { name: "ZERO WIDTH SPACE", label: "ZWSP" },
  0x200e: { name: "LEFT-TO-RIGHT MARK", label: "LRM" },
  0x200f: { name: "RIGHT-TO-LEFT MARK", label: "RLM" },
  0x202a: { name: "LEFT-TO-RIGHT EMBEDDING", label: "LRE" },
  0x202b: { name: "RIGHT-TO-LEFT EMBEDDING", label: "RLE" },
  0x202c: { name: "POP DIRECTIONAL FORMATTING", label: "PDF" },
  0x202d: { name: "LEFT-TO-RIGHT OVERRIDE", label: "LRO" },
  0x202e: { name: "RIGHT-TO-LEFT OVERRIDE", label: "RLO" },
  0x2060: { name: "WORD JOINER", label: "WJ" },
  0x2061: { name: "FUNCTION APPLICATION", label: "FA" },
  0x2062: { name: "INVISIBLE TIMES", label: "IT" },
  0x2063: { name: "INVISIBLE SEPARATOR", label: "IS" },
  0x2064: { name: "INVISIBLE PLUS", label: "IP" },
  0x2066: { name: "LEFT-TO-RIGHT ISOLATE", label: "LRI" },
  0x2067: { name: "RIGHT-TO-LEFT ISOLATE", label: "RLI" },
  0x2068: { name: "FIRST STRONG ISOLATE", label: "FSI" },
  0x2069: { name: "POP DIRECTIONAL ISOLATE", label: "PDI" },
  0xfeff: { name: "ZERO WIDTH NO-BREAK SPACE", label: "BOM" },
};

const CONTEXT_HIDDEN: Record<number, { name: string; label: string }> = {
  0x200c: { name: "ZERO WIDTH NON-JOINER", label: "ZWNJ" },
  0x200d: { name: "ZERO WIDTH JOINER", label: "ZWJ" },
};

function isAsciiLetter(ch: string | undefined): boolean {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
}

function isEmojiLike(ch: string | undefined): boolean {
  if (!ch) return false;
  const cp = ch.codePointAt(0) ?? 0;
  return cp >= 0x1f300 || (cp >= 0x2600 && cp <= 0x27bf);
}

export function findHiddenChars(content: string): HiddenChar[] {
  const found: HiddenChar[] = [];
  for (let i = 0; i < content.length; ) {
    const cp = content.codePointAt(i) ?? 0;
    const width = cp > 0xffff ? 2 : 1;
    const always = ALWAYS_HIDDEN[cp];
    if (always) {
      if (!(cp === 0xfeff && i === 0)) {
        found.push({ index: i, codePoint: cp, name: always.name, label: always.label });
      }
    } else {
      const ctx = CONTEXT_HIDDEN[cp];
      if (ctx) {
        const prev = content[i - 1];
        const next = content[i + width];
        const splitsAscii = isAsciiLetter(prev) || isAsciiLetter(next);
        const emojiJoin = isEmojiLike(prev) && isEmojiLike(next);
        if (splitsAscii && !emojiJoin) {
          found.push({ index: i, codePoint: cp, name: ctx.name, label: ctx.label });
        }
      }
    }
    i += width;
  }
  return found;
}

export function revealHidden(content: string): string {
  let out = "";
  for (let i = 0; i < content.length; ) {
    const cp = content.codePointAt(i) ?? 0;
    const width = cp > 0xffff ? 2 : 1;
    const meta = ALWAYS_HIDDEN[cp] ?? CONTEXT_HIDDEN[cp];
    if (meta && !(cp === 0xfeff && i === 0)) {
      out += `[${meta.label}]`;
    } else {
      out += content.slice(i, i + width);
    }
    i += width;
  }
  return out;
}

export function isTagCodePoint(cp: number): boolean {
  return cp >= 0xe0000 && cp <= 0xe007f;
}

export interface TagRun {
  start: number;
  end: number;
  decoded: string;
}

export function findTagRuns(content: string): TagRun[] {
  const runs: TagRun[] = [];
  let runStart = -1;
  let decoded = "";
  for (let i = 0; i < content.length; ) {
    const cp = content.codePointAt(i) ?? 0;
    const width = cp > 0xffff ? 2 : 1;
    if (isTagCodePoint(cp)) {
      if (runStart < 0) {
        runStart = i;
        decoded = "";
      }
      const ascii = cp - 0xe0000;
      if (ascii >= 0x20 && ascii <= 0x7e) decoded += String.fromCharCode(ascii);
    } else if (runStart >= 0) {
      runs.push({ start: runStart, end: i, decoded });
      runStart = -1;
      decoded = "";
    }
    i += width;
  }
  if (runStart >= 0) runs.push({ start: runStart, end: content.length, decoded });
  return runs;
}

export function decodeTagText(content: string): string {
  return findTagRuns(content)
    .map((run) => run.decoded)
    .join("");
}

export function stripHidden(content: string): string {
  let out = "";
  for (let i = 0; i < content.length; ) {
    const cp = content.codePointAt(i) ?? 0;
    const width = cp > 0xffff ? 2 : 1;
    if (!ALWAYS_HIDDEN[cp] && !CONTEXT_HIDDEN[cp]) {
      out += content.slice(i, i + width);
    }
    i += width;
  }
  return out;
}
