import { classifyFile, type Finding, type ScanResult, type SourceFile } from "@skillscan/core";
import { INDEX_ENTRIES, type IndexEntry, type IndexFinding, type IndexGrade, type IndexKind, type IndexSeverity } from "./benchmarkData.js";
import { canonicalizePublicUrl, githubRepoFromUrl } from "./canonicalUrl.js";

export const PUBLIC_INDEX_LIMIT = 1000;
export const MAX_FINDINGS = 50;
export const MAX_CANONICAL_URL = 2048;
export const MAX_DISPLAY_URL = 2048;
export const MAX_NAME = 160;
export const MAX_OWNER = 120;
export const MAX_FINDINGS_JSON = 80_000;

const GRADES = new Set<IndexGrade>(["A", "B", "C", "D", "F"]);
const SEVERITIES = new Set<IndexSeverity>(["critical", "high", "medium", "low", "info"]);
const GENERIC_FILE = /^(?:skill\.md|mcp\.json|\.mcp\.json|readme\.md|package\.json)$/i;

export interface PublicScanRow {
  canonical_url: string;
  display_url: string;
  name: string;
  owner: string;
  target_type: IndexKind;
  score: number;
  grade: string;
  status: "clean" | "flagged";
  findings_count: number;
  findings_json: string;
  files_scanned: number;
  scanned_at: string;
  scan_count: number;
}

export interface PublicIndexStats {
  total: number;
  clean: number;
  flagged: number;
  skills: number;
  mcp: number;
  skillClean: number;
  skillFlagged: number;
  mcpClean: number;
  mcpFlagged: number;
  skillAverage: number;
  mcpAverage: number;
}

export interface PublicIndexPayload {
  items: IndexEntry[];
  stats: PublicIndexStats;
}

export interface PublicScanRecord {
  canonicalUrl: string;
  displayUrl: string;
  name: string;
  owner: string;
  targetType: IndexKind;
  score: number;
  grade: IndexGrade;
  status: "clean" | "flagged";
  findingsCount: number;
  findingsJson: string;
  filesScanned: number;
  scannedAt: string;
}

export function clipText(value: string, max: number): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, max);
}

export function staticPublicIndex(): IndexEntry[] {
  return INDEX_ENTRIES;
}

export function findingsFromScan(findings: Finding[]): IndexFinding[] {
  return findings.slice(0, MAX_FINDINGS).map((finding) => ({
    ruleId: clipText(finding.ruleId, 80),
    title: clipText(finding.title, 200),
    severity: finding.severity,
    category: clipText(finding.category, 80),
    file: clipText(finding.file, 300),
    line: Number.isFinite(finding.span.startLine) ? finding.span.startLine : 1,
    column: Number.isFinite(finding.span.startColumn) ? finding.span.startColumn : 1,
    excerpt: clipText(finding.evidence || finding.snippet || "", 400),
    why: clipText(finding.exploit, 800),
    fix: clipText(finding.fix, 800),
  }));
}

export function inferTargetType(files: SourceFile[], sourceUrl: string): IndexKind {
  const kinds = files.map((file) => classifyFile(file.path, file.content));
  const skillish = kinds.some((kind) => kind === "skill" || kind === "instruction");
  const mcpish = kinds.some(
    (kind) => kind === "mcp-config" || kind === "mcp-source" || kind === "tool-schema" || kind === "plugin-manifest",
  );
  if (skillish && !mcpish) return "skill";
  if (mcpish && !skillish) return "mcp";
  if (/\/skills\//i.test(sourceUrl) || /skill\.md(?:$|[?#])/i.test(sourceUrl)) return "skill";
  if (skillish) return "skill";
  return "mcp";
}

export function describePublicTarget(canonical: string): { name: string; owner: string; displayUrl: string } {
  let url: URL;
  try {
    url = new URL(canonical);
  } catch {
    return { name: clipText(canonical, MAX_NAME) || "scan", owner: "unknown", displayUrl: canonical };
  }

  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const repo = githubRepoFromUrl(canonical);
  if (repo) {
    let name = parts[1] || repo;
    if (url.hostname === "github.com" && (parts[2] === "tree" || parts[2] === "blob" || parts[2] === "raw")) {
      name = parts[parts.length - 1] || name;
    } else if (parts.length > 2) {
      name = parts[parts.length - 1] || name;
    }
    if (GENERIC_FILE.test(name) && parts.length >= 2) {
      const parent = parts[parts.length - 2];
      if (parent && parent !== "tree" && parent !== "blob" && parent !== "raw") name = parent;
    }
    return {
      name: clipText(name, MAX_NAME) || repo,
      owner: clipText(repo, MAX_OWNER),
      displayUrl: clipText(canonical, MAX_DISPLAY_URL),
    };
  }

  let name = parts[parts.length - 1] || url.hostname;
  if (GENERIC_FILE.test(name) && parts.length >= 2) name = parts[parts.length - 2] || name;
  return {
    name: clipText(name, MAX_NAME) || url.hostname,
    owner: clipText(url.hostname, MAX_OWNER),
    displayUrl: clipText(canonical, MAX_DISPLAY_URL),
  };
}

export function recordFromScan(sourceUrl: string, result: ScanResult, files: SourceFile[]): PublicScanRecord | null {
  const canonicalUrl = canonicalizePublicUrl(sourceUrl);
  if (!canonicalUrl || canonicalUrl.length > MAX_CANONICAL_URL) return null;
  const described = describePublicTarget(canonicalUrl);
  const findings = findingsFromScan(result.findings);
  let findingsJson = JSON.stringify(findings);
  if (findingsJson.length > MAX_FINDINGS_JSON) {
    findingsJson = JSON.stringify(findings.slice(0, 10));
  }
  const grade = GRADES.has(result.grade) ? result.grade : "F";
  const score = Math.max(0, Math.min(100, Math.round(result.score)));
  const findingsCount = findings.length;
  return {
    canonicalUrl,
    displayUrl: described.displayUrl,
    name: described.name,
    owner: described.owner,
    targetType: inferTargetType(files, canonicalUrl),
    score,
    grade,
    status: findingsCount === 0 ? "clean" : "flagged",
    findingsCount,
    findingsJson,
    filesScanned: Math.max(1, result.filesScanned || files.length || 1),
    scannedAt: result.scannedAt || new Date().toISOString(),
  };
}

export function rowToIndexEntry(row: PublicScanRow): IndexEntry | null {
  const kind: IndexKind = row.target_type === "mcp" ? "mcp" : "skill";
  const grade = GRADES.has(row.grade as IndexGrade) ? (row.grade as IndexGrade) : "F";
  const findings = parseFindings(row.findings_json);
  const canonical = clipText(row.canonical_url, MAX_CANONICAL_URL);
  if (!canonical) return null;
  return {
    id: `live:${canonical}`,
    kind,
    name: clipText(row.name, MAX_NAME) || "scan",
    repo: clipText(row.owner, MAX_OWNER) || "unknown",
    description: "",
    githubUrl: clipText(row.display_url, MAX_DISPLAY_URL) || canonical,
    score: Math.max(0, Math.min(100, Math.round(Number(row.score) || 0))),
    grade,
    findings,
  };
}

export function mergePublicIndex(liveRows: PublicScanRow[], seeded: IndexEntry[] = INDEX_ENTRIES): IndexEntry[] {
  const merged = new Map<string, IndexEntry>();
  for (const entry of seeded) {
    const key = canonicalizePublicUrl(entry.githubUrl) ?? entry.githubUrl;
    merged.set(key, entry);
  }
  const ordered = [...liveRows].sort((a, b) => a.scanned_at.localeCompare(b.scanned_at));
  for (const row of ordered) {
    const item = rowToIndexEntry(row);
    if (!item) continue;
    const key = canonicalizePublicUrl(row.canonical_url) ?? row.canonical_url;
    merged.set(key, item);
  }
  return [...merged.values()];
}

export function statsForItems(items: IndexEntry[]): PublicIndexStats {
  const skills = items.filter((item) => item.kind === "skill");
  const servers = items.filter((item) => item.kind === "mcp");
  const skillClean = skills.filter((item) => item.findings.length === 0).length;
  const mcpClean = servers.filter((item) => item.findings.length === 0).length;
  return {
    total: items.length,
    clean: items.filter((item) => item.findings.length === 0).length,
    flagged: items.filter((item) => item.findings.length > 0).length,
    skills: skills.length,
    mcp: servers.length,
    skillClean,
    skillFlagged: skills.length - skillClean,
    mcpClean,
    mcpFlagged: servers.length - mcpClean,
    skillAverage: averageScore(skills),
    mcpAverage: averageScore(servers),
  };
}

export function payloadFromItems(items: IndexEntry[]): PublicIndexPayload {
  return { items, stats: statsForItems(items) };
}

function parseFindings(raw: string): IndexFinding[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_FINDINGS).flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const finding = item as Partial<IndexFinding>;
      const severity = SEVERITIES.has(finding.severity as IndexSeverity) ? (finding.severity as IndexSeverity) : "info";
      return [
        {
          ruleId: clipText(String(finding.ruleId ?? ""), 80),
          title: clipText(String(finding.title ?? "Finding"), 200),
          severity,
          category: clipText(String(finding.category ?? ""), 80),
          file: clipText(String(finding.file ?? ""), 300),
          line: Number(finding.line) || 1,
          column: Number(finding.column) || 1,
          excerpt: clipText(String(finding.excerpt ?? ""), 400),
          why: clipText(String(finding.why ?? ""), 800),
          fix: clipText(String(finding.fix ?? ""), 800),
        },
      ];
    });
  } catch {
    return [];
  }
}

function averageScore(entries: IndexEntry[]): number {
  if (entries.length === 0) return 0;
  return entries.reduce((sum, entry) => sum + entry.score, 0) / entries.length;
}
