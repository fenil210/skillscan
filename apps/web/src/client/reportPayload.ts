import { countFindingClasses, countSeverities, toMarkdown, toSarif, type Finding, type Grade, type ScanResult, type Severity, type SourceFile } from "@skillscan/core";
import type { IndexFinding } from "../shared/benchmarkData";
import type { PinState } from "../shared/protocol";
import type { ScanResponse } from "./api";

export interface NormalizedReport extends ScanResponse {
  reportId?: string;
  githubOwner?: string;
  githubRepo?: string;
  sourceUrl?: string;
}

const GRADES = new Set<Grade>(["A", "B", "C", "D", "F"]);
const SEVERITIES = new Set<Severity>(["critical", "high", "medium", "low", "info"]);

export function normalizeReportPayload(body: unknown): NormalizedReport {
  if (!body || typeof body !== "object") throw new Error("This report is not available.");
  const raw = body as Record<string, unknown>;
  const nested = raw.report && typeof raw.report === "object" ? (raw.report as Record<string, unknown>) : raw;
  const result = readResult(nested) ?? readResult(raw) ?? resultFromPublicReport(nested) ?? resultFromPublicReport(raw);
  if (!result) throw new Error("This report is not available.");

  const files = readFiles(nested.files) ?? readFiles(raw.files) ?? filesFromFindings(result);
  const markdown = typeof nested.markdown === "string" ? nested.markdown : typeof raw.markdown === "string" ? raw.markdown : toMarkdown(result);
  const sarif = nested.sarif ?? raw.sarif ?? toSarif(result);
  const pin = readPin(nested.pin) ?? readPin(raw.pin);
  const reportId = readString(nested.id) ?? readString(nested.reportId) ?? readString(raw.id) ?? readString(raw.reportId);
  const repoPair = splitRepo(readString(nested.repo) ?? readString(raw.repo) ?? "");
  const githubOwner =
    readString(nested.owner) ?? readString(nested.githubOwner) ?? readString(raw.owner) ?? readString(raw.githubOwner) ?? repoPair?.owner;
  const githubRepo =
    readString(nested.githubRepo) ?? readString(raw.githubRepo) ?? repoPair?.repo;
  const sourceUrl =
    readString(nested.source) ??
    readString(nested.githubUrl) ??
    readString(nested.sourceUrl) ??
    readString(raw.source) ??
    readString(raw.githubUrl) ??
    readString(raw.sourceUrl);

  return {
    result,
    files,
    markdown,
    sarif,
    pin,
    reportId,
    githubOwner: githubOwner?.toLowerCase(),
    githubRepo: githubRepo?.replace(/\.git$/i, "").toLowerCase(),
    sourceUrl,
  };
}

function readResult(value: Record<string, unknown>): ScanResult | null {
  const candidate = value.result && typeof value.result === "object" ? (value.result as Record<string, unknown>) : null;
  if (!candidate) return null;
  if (!Array.isArray(candidate.findings) || typeof candidate.score !== "number" || typeof candidate.grade !== "string") return null;
  if (!isScanFindingList(candidate.findings)) return null;
  return candidate as unknown as ScanResult;
}

function resultFromPublicReport(value: Record<string, unknown>): ScanResult | null {
  if (!Array.isArray(value.findings) || typeof value.score !== "number" || typeof value.grade !== "string") return null;
  if (!GRADES.has(value.grade as Grade)) return null;
  const findings = value.findings.flatMap((item, index) => {
    const finding = findingFromPublic(item, index);
    return finding ? [finding] : [];
  });
  const classes = countFindingClasses(findings);
  return {
    target: readString(value.target) ?? readString(value.repo) ?? "report",
    scannedAt: readString(value.scannedAt) ?? new Date().toISOString(),
    filesScanned: Math.max(1, new Set(findings.map((finding) => finding.file)).size || 1),
    findings,
    score: Math.max(0, Math.min(100, Math.round(value.score))),
    grade: value.grade as Grade,
    counts: countSeverities(findings),
    threatCount: classes.threatCount,
    hygieneCount: classes.hygieneCount,
    tools: [],
  };
}

function findingFromPublic(value: unknown, index: number): Finding | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Partial<IndexFinding> & Partial<Finding>;
  if (item.span && typeof item.exploit === "string") return item as Finding;
  const severity = SEVERITIES.has(item.severity as Severity) ? (item.severity as Severity) : "info";
  const line = Number(item.line) || 1;
  const column = Number(item.column) || 1;
  const file = readString(item.file) ?? "report";
  const title = readString(item.title) ?? "Finding";
  return {
    id: `${readString(item.ruleId) ?? "finding"}:${file}:${line}:${column}:${index}`,
    ruleId: readString(item.ruleId) ?? "finding",
    severity,
    category: (readString(item.category) as Finding["category"]) || "hygiene",
    title,
    message: title,
    exploit: readString(item.why) ?? title,
    fix: readString(item.fix) ?? "Review the finding and remove the unsafe instruction.",
    file,
    span: { startLine: line, startColumn: column, endLine: line, endColumn: column },
    snippet: readString(item.excerpt) ?? "",
    evidence: readString(item.excerpt),
  };
}

function isScanFindingList(findings: unknown[]): boolean {
  if (findings.length === 0) return true;
  const first = findings[0];
  return Boolean(first && typeof first === "object" && "span" in first);
}

function readFiles(value: unknown): SourceFile[] | null {
  if (!Array.isArray(value)) return null;
  const files = value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const file = item as { path?: unknown; content?: unknown };
    if (typeof file.path !== "string" || typeof file.content !== "string") return [];
    return [{ path: file.path, content: file.content }];
  });
  return files.length > 0 ? files : null;
}

function filesFromFindings(result: ScanResult): SourceFile[] {
  const byPath = new Map<string, string[]>();
  for (const finding of result.findings) {
    const lines = byPath.get(finding.file) ?? [];
    lines.push(finding.snippet || finding.evidence || finding.title);
    byPath.set(finding.file, lines);
  }
  if (byPath.size === 0) return [{ path: result.target || "report", content: "No findings." }];
  return [...byPath.entries()].map(([path, lines]) => ({ path, content: lines.join("\n") }));
}

function splitRepo(value: string): { owner: string; repo: string } | null {
  const match = value.trim().match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!match) return null;
  return { owner: match[1]!, repo: match[2]! };
}

function readPin(value: unknown): PinState | undefined {
  if (value === "checked" || value === "absent" || value === "unreadable") return value;
  return undefined;
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
