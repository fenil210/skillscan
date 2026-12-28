export const EXCERPT_RADIUS = 6;
export const SHORT_FILE_LINES = 20;

export interface LineWindow {
  startLine: number;
  endLine: number;
  totalLines: number;
  hiddenAbove: number;
  hiddenBelow: number;
  fullFile: boolean;
  canToggle: boolean;
}

export function lineWindow(
  totalLines: number,
  startLine: number,
  endLine: number,
  preferFullFile = false,
): LineWindow {
  const total = normalizeCount(totalLines);
  if (total === 0) {
    return {
      startLine: 1,
      endLine: 0,
      totalLines: 0,
      hiddenAbove: 0,
      hiddenBelow: 0,
      fullFile: true,
      canToggle: false,
    };
  }

  const start = clampLine(startLine, total);
  const end = Math.max(start, clampLine(endLine, total));
  const excerptStart = Math.max(1, start - EXCERPT_RADIUS);
  const excerptEnd = Math.min(total, end + EXCERPT_RADIUS);
  const excerptIsFull = excerptStart === 1 && excerptEnd === total;
  const shortFile = total <= SHORT_FILE_LINES;
  const showFull = shortFile || preferFullFile || excerptIsFull;

  if (showFull) {
    return {
      startLine: 1,
      endLine: total,
      totalLines: total,
      hiddenAbove: 0,
      hiddenBelow: 0,
      fullFile: true,
      canToggle: !shortFile && !excerptIsFull,
    };
  }

  return {
    startLine: excerptStart,
    endLine: excerptEnd,
    totalLines: total,
    hiddenAbove: excerptStart - 1,
    hiddenBelow: total - excerptEnd,
    fullFile: false,
    canToggle: true,
  };
}

export function isFlaggedLine(line: number, startLine: number, endLine: number): boolean {
  const start = Math.min(startLine, endLine);
  const end = Math.max(startLine, endLine);
  return line >= start && line <= end;
}

export function hiddenLinesLabel(count: number, side: "above" | "below"): string {
  const noun = count === 1 ? "line" : "lines";
  return `··· ${count} ${noun} ${side}`;
}

export function fullFileToggleLabel(fullFile: boolean, totalLines: number): string {
  return fullFile ? "Show excerpt" : `Show full file (${totalLines} lines)`;
}

export function codePaneIsScrollable(scrollHeight: number, clientHeight: number): boolean {
  return scrollHeight - clientHeight > 1;
}

function normalizeCount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

function clampLine(line: number, totalLines: number): number {
  if (!Number.isFinite(line)) return 1;
  return Math.min(totalLines, Math.max(1, Math.trunc(line)));
}
