import { INDEX_ENTRIES, INDEX_SCANNED_ON, type IndexEntry, type IndexFinding, type IndexGrade, type IndexKind } from "../shared/benchmarkData.js";
import { canonicalizePublicUrl, githubRepoFromUrl } from "../shared/canonicalUrl.js";
import { rowToIndexEntry, type PublicScanRow } from "../shared/publicIndex.js";
import { loadPublicScanRows, type PublicIndexDb } from "./publicIndex.js";

export interface ScanReport {
  id: string;
  target: string;
  repo: string;
  source: string;
  type: IndexKind;
  grade: IndexGrade;
  score: number;
  summary: string;
  findings: IndexFinding[];
  scannedAt: string;
  permalink: string;
  canonicalUrl: string;
}

const GRADES = new Set<IndexGrade>(["A", "B", "C", "D", "F"]);

export function permalinkFor(id: string): string {
  return `/r/${id}`;
}

export async function liveReportId(canonicalUrl: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalUrl));
  return [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function reportIdForCanonical(canonicalUrl: string): Promise<string> {
  const curated = INDEX_ENTRIES.find((entry) => canonicalizePublicUrl(entry.githubUrl) === canonicalUrl);
  if (curated) return curated.id;
  return liveReportId(canonicalUrl);
}

export async function listScanReports(db: PublicIndexDb | undefined): Promise<ScanReport[]> {
  const rows = await loadPublicScanRows(db);
  const reports = new Map<string, ScanReport>();
  for (const entry of INDEX_ENTRIES) {
    const report = reportFromIndexEntry(entry, INDEX_SCANNED_ON);
    reports.set(report.canonicalUrl, report);
  }
  const ordered = [...rows].sort((a, b) => a.scanned_at.localeCompare(b.scanned_at));
  for (const row of ordered) {
    const report = await reportFromRow(row);
    if (!report) continue;
    const existing = reports.get(report.canonicalUrl);
    reports.set(report.canonicalUrl, existing ? { ...report, id: existing.id, permalink: permalinkFor(existing.id) } : report);
  }
  return [...reports.values()];
}

export async function findReportById(db: PublicIndexDb | undefined, id: string): Promise<ScanReport | null> {
  const needle = id.trim();
  if (!needle) return null;
  const reports = await listScanReports(db);
  return reports.find((report) => report.id === needle) ?? null;
}

export async function findReportByGithub(
  db: PublicIndexDb | undefined,
  owner: string,
  repo: string,
): Promise<ScanReport | null> {
  const key = normalizeRepoKey(owner, repo);
  if (!key) return null;
  const matches = (await listScanReports(db)).filter((report) => report.repo.toLowerCase() === key);
  if (matches.length === 0) return null;
  return matches.reduce((worst, report) => (report.score < worst.score ? report : worst));
}

export function normalizeRepoKey(owner: string, repo: string): string | null {
  const left = owner.trim().toLowerCase();
  const right = repo.trim().replace(/\.git$/i, "").toLowerCase();
  if (!left || !right) return null;
  if (!/^[a-z0-9_.-]+$/.test(left) || !/^[a-z0-9_.-]+$/.test(right)) return null;
  return `${left}/${right}`;
}

export function reportSummary(report: Pick<ScanReport, "summary" | "findings" | "grade" | "score">): string {
  if (report.summary.trim()) return report.summary.trim();
  if (report.findings.length === 0) return `Grade ${report.grade} with a score of ${report.score}/100 and no findings.`;
  const noun = report.findings.length === 1 ? "finding" : "findings";
  return `Grade ${report.grade} with a score of ${report.score}/100 and ${report.findings.length} ${noun}.`;
}

export function publicReportPayload(report: ScanReport): Omit<ScanReport, "canonicalUrl"> {
  const { canonicalUrl: _canonicalUrl, ...payload } = report;
  return { ...payload, summary: reportSummary(report) };
}

function reportFromIndexEntry(entry: IndexEntry, scannedAt: string): ScanReport {
  const canonicalUrl = canonicalizePublicUrl(entry.githubUrl) ?? entry.githubUrl;
  return {
    id: entry.id,
    target: entry.name,
    repo: entry.repo,
    source: entry.githubUrl,
    type: entry.kind,
    grade: entry.grade,
    score: entry.score,
    summary: entry.description,
    findings: entry.findings,
    scannedAt,
    permalink: permalinkFor(entry.id),
    canonicalUrl,
  };
}

async function reportFromRow(row: PublicScanRow): Promise<ScanReport | null> {
  const entry = rowToIndexEntry(row);
  if (!entry) return null;
  const canonicalUrl = canonicalizePublicUrl(row.canonical_url) ?? row.canonical_url;
  const curated = INDEX_ENTRIES.find((item) => canonicalizePublicUrl(item.githubUrl) === canonicalUrl);
  const id = curated?.id ?? (await liveReportId(canonicalUrl));
  const repo = githubRepoFromUrl(canonicalUrl) ?? entry.repo;
  const grade = GRADES.has(entry.grade) ? entry.grade : "F";
  return {
    id,
    target: entry.name,
    repo,
    source: entry.githubUrl,
    type: entry.kind,
    grade,
    score: entry.score,
    summary: curated?.description ?? "",
    findings: entry.findings,
    scannedAt: row.scanned_at,
    permalink: permalinkFor(id),
    canonicalUrl,
  };
}
