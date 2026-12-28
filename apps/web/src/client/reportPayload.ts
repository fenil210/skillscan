import { toMarkdown, toSarif, type ScanResult, type SourceFile } from "@skillscan/core";
import type { PinState } from "../shared/protocol";
import type { ScanResponse } from "./api";

export interface NormalizedReport extends ScanResponse {
  reportId?: string;
  githubOwner?: string;
  githubRepo?: string;
  sourceUrl?: string;
}

export function normalizeReportPayload(body: unknown): NormalizedReport {
  if (!body || typeof body !== "object") throw new Error("This report is not available.");
  const raw = body as Record<string, unknown>;
  const nested = raw.report && typeof raw.report === "object" ? (raw.report as Record<string, unknown>) : raw;
  const result = readResult(nested) ?? readResult(raw);
  if (!result) throw new Error("This report is not available.");

  const files = readFiles(nested.files) ?? readFiles(raw.files) ?? filesFromFindings(result);
  const markdown = typeof nested.markdown === "string" ? nested.markdown : typeof raw.markdown === "string" ? raw.markdown : toMarkdown(result);
  const sarif = nested.sarif ?? raw.sarif ?? toSarif(result);
  const pin = readPin(nested.pin) ?? readPin(raw.pin);
  const reportId = readString(nested.id) ?? readString(nested.reportId) ?? readString(raw.id) ?? readString(raw.reportId);
  const githubOwner = readString(nested.owner) ?? readString(nested.githubOwner) ?? readString(raw.owner) ?? readString(raw.githubOwner);
  const githubRepo = readString(nested.repo) ?? readString(nested.githubRepo) ?? readString(raw.repo) ?? readString(raw.githubRepo);
  const sourceUrl = readString(nested.githubUrl) ?? readString(nested.sourceUrl) ?? readString(raw.githubUrl) ?? readString(raw.sourceUrl);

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
  const candidate = value.result && typeof value.result === "object" ? value.result : value;
  if (!candidate || typeof candidate !== "object") return null;
  const result = candidate as Partial<ScanResult>;
  if (!Array.isArray(result.findings) || typeof result.score !== "number" || typeof result.grade !== "string") return null;
  return result as ScanResult;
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

function readPin(value: unknown): PinState | undefined {
  if (value === "checked" || value === "absent" || value === "unreadable") return value;
  return undefined;
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
