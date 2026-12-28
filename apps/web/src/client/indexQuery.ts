import type { IndexEntry, IndexGrade, IndexKind, IndexSeverity } from "../shared/benchmarkData";

export type KindFilter = "all" | IndexKind;
export type StatusFilter = "all" | "flagged" | "clean";
export type GradeFilter = "any" | "A" | "BC" | "DF";
export type SortKey = "score-asc" | "score-desc" | "name";

export interface IndexFilters {
  kind: KindFilter;
  status: StatusFilter;
  grade: GradeFilter;
  search: string;
}

export interface IndexQuery extends IndexFilters {
  sort: SortKey;
}

export interface IndexFacetCounts {
  kind: Record<KindFilter, number>;
  status: Record<StatusFilter, number>;
  grade: Record<GradeFilter, number>;
}

export const DEFAULT_INDEX_FILTERS: IndexFilters = {
  kind: "all",
  status: "all",
  grade: "any",
  search: "",
};

export interface IndexSummary {
  total: number;
  clean: number;
  flagged: number;
  averageScore: number;
}

const SEVERITY_ORDER: IndexSeverity[] = ["critical", "high", "medium", "low", "info"];

export function isClean(entry: IndexEntry): boolean {
  return entry.findings.length === 0;
}

export function summarizeEntries(entries: IndexEntry[]): IndexSummary {
  const total = entries.length;
  const clean = entries.filter(isClean).length;
  const flagged = total - clean;
  const averageScore = total === 0 ? 0 : entries.reduce((sum, entry) => sum + entry.score, 0) / total;
  return { total, clean, flagged, averageScore };
}

export function formatAverage(score: number): string {
  const rounded = Math.round(score * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function findingSummary(entry: IndexEntry): string {
  if (entry.findings.length === 0) return "No findings";
  const counts = new Map<IndexSeverity, number>();
  for (const finding of entry.findings) {
    counts.set(finding.severity, (counts.get(finding.severity) ?? 0) + 1);
  }
  return SEVERITY_ORDER.filter((severity) => (counts.get(severity) ?? 0) > 0)
    .map((severity) => `${counts.get(severity)} ${severity}`)
    .join(" · ");
}

export function matchesSearch(entry: IndexEntry, search: string): boolean {
  const needle = search.trim().toLowerCase();
  if (!needle) return true;
  if (entry.name.toLowerCase().includes(needle)) return true;
  if (entry.repo.toLowerCase().includes(needle)) return true;
  if (entry.description.toLowerCase().includes(needle)) return true;
  return entry.findings.some(
    (finding) => finding.ruleId.toLowerCase().includes(needle) || finding.title.toLowerCase().includes(needle),
  );
}

export function matchesStatus(entry: IndexEntry, status: StatusFilter): boolean {
  if (status === "all") return true;
  if (status === "flagged") return !isClean(entry);
  return isClean(entry);
}

export function matchesGrade(entry: IndexEntry, grade: GradeFilter): boolean {
  if (grade === "any") return true;
  if (grade === "A") return entry.grade === "A";
  if (grade === "BC") return entry.grade === "B" || entry.grade === "C";
  return entry.grade === "D" || entry.grade === "F";
}

export function filterEntries(entries: IndexEntry[], query: IndexFilters): IndexEntry[] {
  return entries.filter((entry) => {
    if (query.kind !== "all" && entry.kind !== query.kind) return false;
    if (!matchesStatus(entry, query.status)) return false;
    if (!matchesGrade(entry, query.grade)) return false;
    return matchesSearch(entry, query.search);
  });
}

export function facetCounts(entries: IndexEntry[], query: IndexFilters): IndexFacetCounts {
  const withoutKind = filterEntries(entries, { ...query, kind: "all" });
  const withoutStatus = filterEntries(entries, { ...query, status: "all" });
  const withoutGrade = filterEntries(entries, { ...query, grade: "any" });
  return {
    kind: {
      all: withoutKind.length,
      skill: withoutKind.filter((entry) => entry.kind === "skill").length,
      mcp: withoutKind.filter((entry) => entry.kind === "mcp").length,
    },
    status: {
      all: withoutStatus.length,
      flagged: withoutStatus.filter((entry) => !isClean(entry)).length,
      clean: withoutStatus.filter(isClean).length,
    },
    grade: {
      any: withoutGrade.length,
      A: withoutGrade.filter((entry) => entry.grade === "A").length,
      BC: withoutGrade.filter((entry) => entry.grade === "B" || entry.grade === "C").length,
      DF: withoutGrade.filter((entry) => entry.grade === "D" || entry.grade === "F").length,
    },
  };
}

export function filtersAreActive(query: IndexFilters): boolean {
  return query.kind !== "all" || query.status !== "all" || query.grade !== "any" || query.search.trim() !== "";
}

export function showingLabel(shown: number, total: number): string {
  return `Showing ${shown} of ${total}`;
}

export function optionIsDisabled(count: number, selected: boolean): boolean {
  return count === 0 && !selected;
}

export function sortEntries(entries: IndexEntry[], sort: SortKey): IndexEntry[] {
  const next = [...entries];
  next.sort((a, b) => {
    if (sort === "name") {
      const byName = a.name.localeCompare(b.name, "en", { sensitivity: "base" });
      if (byName !== 0) return byName;
      return a.repo.localeCompare(b.repo, "en", { sensitivity: "base" });
    }
    const delta = sort === "score-asc" ? a.score - b.score : b.score - a.score;
    if (delta !== 0) return delta;
    const byName = a.name.localeCompare(b.name, "en", { sensitivity: "base" });
    if (byName !== 0) return byName;
    return a.id.localeCompare(b.id);
  });
  return next;
}

export function queryIndex(entries: IndexEntry[], query: IndexQuery): IndexEntry[] {
  return sortEntries(filterEntries(entries, query), query.sort);
}

export function gradeClass(grade: IndexGrade): string {
  return `index-grade grade-${grade}`;
}
