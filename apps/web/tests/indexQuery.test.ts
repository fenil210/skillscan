import { describe, expect, it } from "vitest";
import { INDEX_ENTRIES } from "../src/shared/benchmarkData.js";
import {
  DEFAULT_INDEX_FILTERS,
  facetCounts,
  filterEntries,
  filtersAreActive,
  findingSummary,
  formatAverage,
  isClean,
  optionIsDisabled,
  queryIndex,
  showingLabel,
  sortEntries,
  summarizeEntries,
} from "../src/client/indexQuery.js";

describe("public index data", () => {
  it("bundles 100 skills and 100 MCP servers as 200 unique entries", () => {
    const skills = INDEX_ENTRIES.filter((entry) => entry.kind === "skill");
    const servers = INDEX_ENTRIES.filter((entry) => entry.kind === "mcp");
    expect(skills).toHaveLength(100);
    expect(servers).toHaveLength(100);
    expect(INDEX_ENTRIES).toHaveLength(200);
    expect(new Set(INDEX_ENTRIES.map((entry) => entry.id)).size).toBe(200);
    expect(new Set(INDEX_ENTRIES.map((entry) => entry.githubUrl)).size).toBe(200);
  });

  it("keeps a verified score, grade, repo, and GitHub URL on every row", () => {
    for (const entry of INDEX_ENTRIES) {
      expect(entry.score).toBeGreaterThanOrEqual(0);
      expect(entry.score).toBeLessThanOrEqual(100);
      expect(["A", "B", "C", "D", "F"]).toContain(entry.grade);
      expect(entry.repo).toMatch(/^[^/]+\/[^/]+$/);
      expect(entry.githubUrl.startsWith("https://github.com/")).toBe(true);
      expect(entry.githubUrl).toContain(entry.repo);
      expect(isClean(entry)).toBe(entry.score === 100);
    }
  });

  it("matches the verified clean/flagged split and average scores", () => {
    const skills = summarizeEntries(INDEX_ENTRIES.filter((entry) => entry.kind === "skill"));
    const servers = summarizeEntries(INDEX_ENTRIES.filter((entry) => entry.kind === "mcp"));
    const overall = summarizeEntries(INDEX_ENTRIES);
    expect(skills).toMatchObject({ total: 100, clean: 85, flagged: 15 });
    expect(servers).toMatchObject({ total: 100, clean: 23, flagged: 77 });
    expect(overall).toMatchObject({ total: 200, clean: 108, flagged: 92 });
    expect(formatAverage(skills.averageScore)).toBe("98");
    expect(formatAverage(servers.averageScore)).toBe("89.3");
    expect(skills.averageScore).toBeCloseTo(97.99, 2);
    expect(servers.averageScore).toBeCloseTo(89.29, 2);
  });

  it("rewrites only the deprecation-only MCP descriptions", () => {
    const byId = Object.fromEntries(INDEX_ENTRIES.map((entry) => [entry.id, entry]));
    expect(byId["elevenlabs-elevenlabs-mcp"]?.description).toMatch(/ElevenLabs MCP server/);
    expect(byId["elastic-mcp-server-elasticsearch"]?.description).toMatch(/Elasticsearch MCP server/);
    expect(byId["snowflake-labs-mcp"]?.description).toMatch(/Snowflake MCP server/);
    expect(byId["upstash-mcp-server"]?.description).toMatch(/Upstash/);
    expect(byId["dynatrace-oss-dynatrace-mcp"]?.description).toMatch(/Dynatrace MCP server/);
    expect(byId["honeycombio-honeycomb-mcp"]?.description).toMatch(/Honeycomb MCP server/);
    expect(byId["huggingface-skills-hf-cli"]?.score).toBe(75);
    expect(byId["huggingface-skills-hf-cli"]?.grade).toBe("D");
    expect(byId["huggingface-skills-hf-cli"]?.findings[0]?.ruleId).toBe("curl-pipe-shell");
  });
});

describe("public index query", () => {
  it("filters by type, status, grade, and search", () => {
    expect(filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, kind: "skill" })).toHaveLength(100);
    expect(filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, kind: "mcp" })).toHaveLength(100);
    expect(filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, status: "clean" })).toHaveLength(108);
    expect(filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, status: "flagged" })).toHaveLength(92);
    expect(filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, kind: "skill", status: "flagged" })).toHaveLength(15);
    expect(filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, grade: "A" }).every((entry) => entry.grade === "A")).toBe(true);
    expect(
      filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, grade: "BC" }).every((entry) => entry.grade === "B" || entry.grade === "C"),
    ).toBe(true);
    expect(
      filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, grade: "DF" }).every((entry) => entry.grade === "D" || entry.grade === "F"),
    ).toBe(true);
    expect(filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, search: "hf-cli" }).map((entry) => entry.id)).toEqual([
      "huggingface-skills-hf-cli",
    ]);
    expect(filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, search: "huggingface/skills" }).length).toBeGreaterThan(0);
    expect(filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, search: "curl-pipe-shell" }).length).toBeGreaterThan(0);
  });

  it("applies status and grade together and keeps contradictory pairs empty", () => {
    const cleanA = filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, status: "clean", grade: "A" });
    expect(cleanA).toHaveLength(108);
    expect(cleanA.every((entry) => isClean(entry) && entry.grade === "A")).toBe(true);
    expect(filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, status: "clean", grade: "BC" })).toHaveLength(0);
    expect(filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, status: "clean", grade: "DF" })).toHaveLength(0);
    const flaggedA = filterEntries(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, status: "flagged", grade: "A" });
    expect(flaggedA.every((entry) => !isClean(entry) && entry.grade === "A")).toBe(true);
  });

  it("reports live facet counts and disables zero-count options that are not selected", () => {
    const open = facetCounts(INDEX_ENTRIES, DEFAULT_INDEX_FILTERS);
    expect(open.status.clean).toBe(108);
    expect(open.grade.A).toBeGreaterThan(0);
    const clean = facetCounts(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, status: "clean" });
    expect(clean.grade.BC).toBe(0);
    expect(clean.grade.DF).toBe(0);
    expect(clean.grade.A).toBe(108);
    expect(optionIsDisabled(clean.grade.BC, false)).toBe(true);
    expect(optionIsDisabled(clean.grade.A, false)).toBe(false);
    const mid = facetCounts(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, grade: "BC" });
    expect(mid.status.clean).toBe(0);
    expect(mid.status.flagged).toBe(mid.status.all);
    expect(optionIsDisabled(mid.status.clean, false)).toBe(true);
    expect(optionIsDisabled(0, true)).toBe(false);
  });

  it("treats any non-default filter or search as active and labels the live count", () => {
    expect(filtersAreActive(DEFAULT_INDEX_FILTERS)).toBe(false);
    expect(filtersAreActive({ ...DEFAULT_INDEX_FILTERS, kind: "mcp" })).toBe(true);
    expect(filtersAreActive({ ...DEFAULT_INDEX_FILTERS, status: "flagged" })).toBe(true);
    expect(filtersAreActive({ ...DEFAULT_INDEX_FILTERS, grade: "DF" })).toBe(true);
    expect(filtersAreActive({ ...DEFAULT_INDEX_FILTERS, search: "  pdf  " })).toBe(true);
    expect(showingLabel(25, 200)).toBe("Showing 25 of 200");
  });

  it("sorts lowest score first by default intent, then highest, then name", () => {
    const lowest = sortEntries(INDEX_ENTRIES, "score-asc");
    const highest = sortEntries(INDEX_ENTRIES, "score-desc");
    const named = sortEntries(INDEX_ENTRIES, "name");
    expect(lowest[0]?.score).toBeLessThanOrEqual(lowest[1]?.score ?? 100);
    expect(highest[0]?.score).toBeGreaterThanOrEqual(highest[1]?.score ?? 0);
    expect(lowest[0]?.score).toBe(Math.min(...INDEX_ENTRIES.map((entry) => entry.score)));
    expect(highest[0]?.score).toBe(Math.max(...INDEX_ENTRIES.map((entry) => entry.score)));
    const names = named.map((entry) => entry.name.toLowerCase());
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
  });

  it("applies filter and sort together and summarizes findings", () => {
    const rows = queryIndex(INDEX_ENTRIES, { ...DEFAULT_INDEX_FILTERS, kind: "mcp", grade: "DF", sort: "score-asc" });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((entry) => entry.kind === "mcp" && (entry.grade === "D" || entry.grade === "F"))).toBe(true);
    expect(rows[0]?.score).toBeLessThanOrEqual(rows[rows.length - 1]?.score ?? 0);
    const clean = INDEX_ENTRIES.find((entry) => entry.findings.length === 0);
    const flagged = INDEX_ENTRIES.find((entry) => entry.id === "huggingface-skills-hf-cli");
    expect(clean && findingSummary(clean)).toBe("No findings");
    expect(flagged && findingSummary(flagged)).toBe("1 critical");
  });
});
