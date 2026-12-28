import type { IndexEntry, IndexGrade, IndexKind, IndexSeverity } from "../shared/benchmarkData";

export type KindFilter = "all" | IndexKind;
export type StatusFilter = "all" | "flagged" | "clean" | "A" | "BC" | "DF";
export type SortKey = "score-asc" | "score-desc" | "name";

export interface IndexQuery {
  kind: KindFilter;
  status: StatusFilter;
  search: string;
  sort: SortKey;
}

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
  if (status === "clean") return isClean(entry);
  if (status === "A") return entry.grade === "A";
  if (status === "BC") return entry.grade === "B" || entry.grade === "C";
  return entry.grade === "D" || entry.grade === "F";
}

export function filterEntries(entries: IndexEntry[], query: Pick<IndexQuery, "kind" | "status" | "search">): IndexEntry[] {
  return entries.filter((entry) => {
    if (query.kind !== "all" && entry.kind !== query.kind) return false;
    if (!matchesStatus(entry, query.status)) return false;
    return matchesSearch(entry, query.search);
  });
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
