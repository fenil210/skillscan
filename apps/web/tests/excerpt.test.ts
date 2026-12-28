import { describe, expect, it } from "vitest";
import {
  EXCERPT_RADIUS,
  SHORT_FILE_LINES,
  codePaneIsScrollable,
  fullFileToggleLabel,
  hiddenLinesLabel,
  isFlaggedLine,
  lineWindow,
} from "../src/client/excerpt.js";

describe("excerpt window", () => {
  it("clamps context at the top of the file", () => {
    const window = lineWindow(40, 2, 2);
    expect(window).toMatchObject({
      startLine: 1,
      endLine: 2 + EXCERPT_RADIUS,
      hiddenAbove: 0,
      hiddenBelow: 40 - (2 + EXCERPT_RADIUS),
      fullFile: false,
      canToggle: true,
    });
    expect(isFlaggedLine(2, 2, 2)).toBe(true);
    expect(isFlaggedLine(1, 2, 2)).toBe(false);
  });

  it("clamps context at the bottom of the file", () => {
    const window = lineWindow(40, 39, 40);
    expect(window).toMatchObject({
      startLine: 39 - EXCERPT_RADIUS,
      endLine: 40,
      hiddenAbove: 39 - EXCERPT_RADIUS - 1,
      hiddenBelow: 0,
      fullFile: false,
      canToggle: true,
    });
    expect(isFlaggedLine(39, 39, 40)).toBe(true);
    expect(isFlaggedLine(40, 39, 40)).toBe(true);
    expect(isFlaggedLine(38, 39, 40)).toBe(false);
  });

  it("shows short files in full without a toggle", () => {
    expect(SHORT_FILE_LINES).toBe(20);
    const window = lineWindow(20, 10, 10);
    expect(window).toMatchObject({
      startLine: 1,
      endLine: 20,
      hiddenAbove: 0,
      hiddenBelow: 0,
      fullFile: true,
      canToggle: false,
    });
  });

  it("keeps a multi-line finding and exact flagged lines inside the excerpt", () => {
    const window = lineWindow(80, 30, 34);
    expect(window.startLine).toBe(30 - EXCERPT_RADIUS);
    expect(window.endLine).toBe(34 + EXCERPT_RADIUS);
    expect(window.hiddenAbove).toBe(23);
    expect(window.hiddenBelow).toBe(40);
    for (let line = 1; line <= 80; line += 1) {
      const flagged = isFlaggedLine(line, 30, 34);
      expect(flagged).toBe(line >= 30 && line <= 34);
      if (flagged) {
        expect(line).toBeGreaterThanOrEqual(window.startLine);
        expect(line).toBeLessThanOrEqual(window.endLine);
      }
    }
  });

  it("expands to the full file when requested and can collapse again", () => {
    const excerpt = lineWindow(120, 50, 50, false);
    const full = lineWindow(120, 50, 50, true);
    expect(excerpt.fullFile).toBe(false);
    expect(full).toMatchObject({
      startLine: 1,
      endLine: 120,
      hiddenAbove: 0,
      hiddenBelow: 0,
      fullFile: true,
      canToggle: true,
    });
    expect(fullFileToggleLabel(false, 120)).toBe("Show full file (120 lines)");
    expect(fullFileToggleLabel(true, 120)).toBe("Show excerpt");
    expect(hiddenLinesLabel(314, "above")).toBe("··· 314 lines above");
    expect(hiddenLinesLabel(1, "below")).toBe("··· 1 line below");
  });

  it("treats an unconstrained mobile code pane as page-scrolled rather than pane-scrolled", () => {
    expect(codePaneIsScrollable(420, 420)).toBe(false);
    expect(codePaneIsScrollable(860, 420)).toBe(true);
  });
});

describe("unicode tag reveal", () => {
  it("keeps excerpt helpers free of em dashes", () => {
    expect(fullFileToggleLabel(false, 12).includes("\u2014")).toBe(false);
    expect(hiddenLinesLabel(3, "above").includes("\u2014")).toBe(false);
  });
});
