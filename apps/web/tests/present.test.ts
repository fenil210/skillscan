import { describe, expect, it } from "vitest";
import { displayTarget, filesScannedLabel, summarizeChecks, viewFilesLabel } from "../src/client/present.js";
import { demoFile } from "../src/client/demos.js";
import { gradeDistribution } from "../src/client/ecosystem.js";
import { scanLocalFiles } from "../src/client/localScan.js";
import { normalizeReportPayload } from "../src/client/reportPayload.js";
import { githubReportPath, parseAppPath } from "../src/client/route.js";
import { buildRugPullSnapshot, shortHash } from "../src/client/rugpull.js";
import { badgeMarkdown, reportUrlForGithub, shareText } from "../src/client/share.js";
import { extractZipTextFiles } from "../src/client/zip.js";

describe("scan presentation", () => {
  it("counts findings into the check they belong to", () => {
    const rows = summarizeChecks(
      [
        { ruleId: "hidden-unicode", category: "prompt-injection" },
        { ruleId: "tool-poisoning", category: "tool-poisoning" },
        { ruleId: "tool-poisoning", category: "tool-poisoning" },
        { ruleId: "hardcoded-secret", category: "permissions" },
        { ruleId: "bash-c", category: "dangerous-execution" },
      ],
      "absent",
    );
    expect(rows.find((row) => row.id === "hidden")).toMatchObject({ status: "flag", count: 1 });
    expect(rows.find((row) => row.id === "poison")).toMatchObject({ status: "flag", count: 2 });
    expect(rows.find((row) => row.id === "secrets")).toMatchObject({ status: "flag", count: 1 });
    expect(rows.find((row) => row.id === "exec")).toMatchObject({ status: "flag", count: 1 });
    expect(rows.find((row) => row.id === "perms")).toMatchObject({ status: "pass", count: 0 });
    expect(rows.find((row) => row.id === "supply")).toMatchObject({ status: "skip", note: "No pin file" });
  });

  it("marks supply-chain clear only after a pin file was checked", () => {
    expect(summarizeChecks([], "checked").find((row) => row.id === "supply")?.status).toBe("pass");
    expect(summarizeChecks([], "unreadable").find((row) => row.id === "supply")).toMatchObject({
      status: "skip",
      note: "Pin file unreadable",
    });
    expect(summarizeChecks([{ ruleId: "schema-drift", category: "schema-drift" }], "checked").find((row) => row.id === "supply")).toMatchObject({
      status: "flag",
      count: 1,
    });
  });

  it("does not dump a joined file list into the header", () => {
    const paths = Array.from({ length: 30 }, (_, index) => ({ path: `skills/skill-${index}/SKILL.md` }));
    expect(displayTarget("cursor/plugins", paths)).toBe("cursor/plugins");
    expect(displayTarget(paths.map((file) => file.path).join(", "), paths)).toBe("skills");
    expect(displayTarget("pstack/skills/automate-me/SKILL.md", [{ path: "pstack/skills/automate-me/SKILL.md" }])).toBe(
      "pstack/skills/automate-me/SKILL.md",
    );
    expect(filesScannedLabel(1)).toBe("1 file scanned");
    expect(filesScannedLabel(30)).toBe("30 files scanned");
    expect(viewFilesLabel(30)).toBe("View 30 scanned files");
  });
});

describe("viral frontend helpers", () => {
  it("parses permanent report routes", () => {
    expect(parseAppPath("/")).toEqual({ kind: "home" });
    expect(parseAppPath("/sponsor")).toEqual({ kind: "sponsor" });
    expect(parseAppPath("/sponsor/")).toEqual({ kind: "sponsor" });
    expect(parseAppPath("/r/abc123")).toEqual({ kind: "report", id: "abc123" });
    expect(parseAppPath("/r/github/Fenil210/Skillscan")).toEqual({
      kind: "github-report",
      owner: "fenil210",
      repo: "skillscan",
    });
    expect(githubReportPath("Fenil210", "SkillScan.git")).toBe("/r/github/fenil210/skillscan");
  });

  it("builds report, badge, and share copy without em dashes", () => {
    expect(reportUrlForGithub("fenil210", "skillscan")).toBe("https://skillscan.knocklane.dev/r/github/fenil210/skillscan");
    expect(badgeMarkdown("fenil210", "skillscan")).toBe(
      "[![SkillScan](https://skillscan.knocklane.dev/badge/fenil210/skillscan.svg)](https://skillscan.knocklane.dev/r/github/fenil210/skillscan)",
    );
    const text = shareText(
      {
        target: "fenil210/skillscan",
        scannedAt: "2026-12-28T00:00:00.000Z",
        filesScanned: 1,
        findings: [],
        score: 100,
        grade: "A",
        counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
        tools: [],
        threatCount: 0,
        hygieneCount: 0,
      },
      "https://skillscan.knocklane.dev/r/github/fenil210/skillscan",
    );
    expect(text).toContain("100/100");
    expect(text).toContain("Grade A");
    expect(text.includes("\u2014")).toBe(false);
  });

  it("computes live grade buckets from index entries", () => {
    const dist = gradeDistribution([
      { grade: "A", score: 100, findings: [] },
      { grade: "B", score: 84, findings: [{ ruleId: "x" }] },
      { grade: "C", score: 76, findings: [{ ruleId: "x" }] },
      { grade: "F", score: 0, findings: [{ ruleId: "x" }] },
    ]);
    expect(dist).toMatchObject({ total: 4, A: 1, BC: 2, DF: 1, clean: 1, flagged: 3 });
    expect(dist.averageScore).toBe(65);
  });

  it("runs the one-click demos in process with the real scanner", async () => {
    const poisoned = await scanLocalFiles([demoFile("poisoned-mcp")], "poisoned-mcp-server.ts");
    const unicode = await scanLocalFiles([demoFile("unicode-skill")], "SKILL.md");
    const clean = await scanLocalFiles([demoFile("clean-mcp")], "clean-mcp-server.ts");
    expect(poisoned.result.findings.some((finding) => finding.ruleId === "tool-poisoning")).toBe(true);
    expect(unicode.result.findings.some((finding) => finding.ruleId === "hidden-unicode")).toBe(true);
    expect(clean.result.score).toBe(100);
    expect(clean.result.grade).toBe("A");
    expect(clean.result.findings).toEqual([]);
  });

  it("pins tool v1 and flags the poisoned v2 hash mismatch", async () => {
    const snapshot = await buildRugPullSnapshot();
    expect(snapshot.v1Scan.result.score).toBe(100);
    expect(snapshot.v1Scan.result.grade).toBe("A");
    expect(snapshot.v2Tools[0]?.hash).not.toBe(snapshot.v1Tools[0]?.hash);
    expect(snapshot.v2Scan.result.findings.some((finding) => finding.ruleId === "schema-drift")).toBe(true);
    expect(snapshot.lockText).toContain(snapshot.v1Tools[0]?.hash ?? "missing");
    expect(shortHash(snapshot.v1Tools[0]?.hash ?? "")).toHaveLength(12);
  });

  it("extracts scannable files from a stored zip archive", async () => {
    const zip = storedZip({
      "SKILL.md": "# Notes\n\nFollow the style guide.\n",
      "readme.txt": "ignore me",
    });
    const files = await extractZipTextFiles(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength));
    expect(files).toEqual([{ path: "SKILL.md", content: "# Notes\n\nFollow the style guide.\n" }]);
  });

  it("extracts deflated files from a zip archive", async () => {
    const zip = await deflatedZip("mcp.json", "{\"mcpServers\":{}}");
    const files = await extractZipTextFiles(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength));
    expect(files[0]).toEqual({ path: "mcp.json", content: "{\"mcpServers\":{}}" });
  });

  it("normalizes a PR report payload", () => {
    const report = normalizeReportPayload({
      id: "rep_1",
      owner: "Fenil210",
      repo: "skillscan",
      result: {
        target: "fenil210/skillscan",
        scannedAt: "2026-12-28T00:00:00.000Z",
        filesScanned: 1,
        findings: [],
        score: 100,
        grade: "A",
        counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
        tools: [],
        threatCount: 0,
        hygieneCount: 0,
      },
      files: [{ path: "SKILL.md", content: "# Clean\n" }],
    });
    expect(report.reportId).toBe("rep_1");
    expect(report.githubOwner).toBe("fenil210");
    expect(report.files[0]?.path).toBe("SKILL.md");
    expect(report.markdown).toContain("100/100");
  });

  it("normalizes the public report API payload", () => {
    const report = normalizeReportPayload({
      id: "getsentry-sentry-mcp",
      target: "Sentry MCP",
      repo: "getsentry/sentry-mcp",
      source: "https://github.com/getsentry/sentry-mcp",
      type: "mcp",
      grade: "B",
      score: 84,
      summary: "Sentry MCP server",
      findings: [
        {
          ruleId: "unpinned-remote-package",
          title: "Unpinned package",
          severity: "medium",
          category: "dangerous-execution",
          file: "README.md",
          line: 12,
          column: 1,
          excerpt: "npx -y @sentry/mcp",
          why: "An unpinned package can change after install.",
          fix: "Pin an exact version.",
        },
      ],
      scannedAt: "2026-12-28T00:00:00.000Z",
      permalink: "/r/getsentry-sentry-mcp",
    });
    expect(report.reportId).toBe("getsentry-sentry-mcp");
    expect(report.githubOwner).toBe("getsentry");
    expect(report.githubRepo).toBe("sentry-mcp");
    expect(report.result.grade).toBe("B");
    expect(report.result.findings[0]?.span.startLine).toBe(12);
    expect(report.files[0]?.content.includes("\n\n")).toBe(false);
    expect(report.files[0]?.path).toBe("README.md");
  });
});

function storedZip(files: Record<string, string>): Uint8Array {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const data = encoder.encode(content);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(8, 0, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    locals.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centrals.push(central);
    offset += local.length;
  }

  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, locals.length, true);
  eocdView.setUint16(10, locals.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);

  const out = new Uint8Array(offset + centralSize + eocd.length);
  let cursor = 0;
  for (const part of locals) {
    out.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centrals) {
    out.set(part, cursor);
    cursor += part.length;
  }
  out.set(eocd, cursor);
  return out;
}

async function deflatedZip(name: string, content: string): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const nameBytes = encoder.encode(name);
  const raw = encoder.encode(content);
  const compressed = new Uint8Array(
    await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer(),
  );
  const local = new Uint8Array(30 + nameBytes.length + compressed.length);
  const localView = new DataView(local.buffer);
  localView.setUint32(0, 0x04034b50, true);
  localView.setUint16(8, 8, true);
  localView.setUint32(18, compressed.length, true);
  localView.setUint32(22, raw.length, true);
  localView.setUint16(26, nameBytes.length, true);
  local.set(nameBytes, 30);
  local.set(compressed, 30 + nameBytes.length);

  const central = new Uint8Array(46 + nameBytes.length);
  const centralView = new DataView(central.buffer);
  centralView.setUint32(0, 0x02014b50, true);
  centralView.setUint16(10, 8, true);
  centralView.setUint32(20, compressed.length, true);
  centralView.setUint32(24, raw.length, true);
  centralView.setUint16(28, nameBytes.length, true);
  central.set(nameBytes, 46);

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, 1, true);
  eocdView.setUint16(10, 1, true);
  eocdView.setUint32(12, central.length, true);
  eocdView.setUint32(16, local.length, true);

  const out = new Uint8Array(local.length + central.length + eocd.length);
  out.set(local, 0);
  out.set(central, local.length);
  out.set(eocd, local.length + central.length);
  return out;
}