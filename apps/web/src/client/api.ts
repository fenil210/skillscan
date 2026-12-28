import type { Finding, ScanResult, Severity } from "@skillscan/core";
import { STAGE, type PinState } from "../shared/protocol";
import type { IndexEntry } from "../shared/benchmarkData";
import type { PublicIndexPayload } from "../shared/publicIndex";
import type { ActiveSponsor, SponsorTier } from "../shared/sponsors";

export interface SampleMeta {
  id: string;
  name: string;
  summary: string;
  filename: string;
}

export interface ScanResponse {
  result: ScanResult;
  files: Array<{ path: string; content: string }>;
  markdown: string;
  sarif: unknown;
  pin?: PinState;
  savedToPublicIndex?: boolean;
  reportId?: string;
  githubOwner?: string;
  githubRepo?: string;
}

export async function fetchSamples(): Promise<SampleMeta[]> {
  const res = await fetch("/api/samples");
  if (!res.ok) throw new Error("Failed to load samples");
  const body = (await res.json()) as { samples: SampleMeta[] };
  return body.samples;
}

export async function fetchActiveSponsors(): Promise<ActiveSponsor[]> {
  const res = await fetch("/api/sponsors/active");
  if (!res.ok) return [];
  const body = (await res.json()) as unknown;
  return Array.isArray(body) ? (body as ActiveSponsor[]) : [];
}

export async function submitSponsorInquiry(input: {
  company: string;
  contactName: string;
  email: string;
  tier: SponsorTier;
  note: string;
}): Promise<string> {
  const res = await fetch("/api/sponsor-inquiries", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; id?: string; error?: string };
  if (!res.ok || !body.ok || !body.id) throw new Error(body.error ?? "Could not send that inquiry.");
  return body.id;
}

export async function fetchPublicIndex(): Promise<IndexEntry[]> {
  const res = await fetch("/api/public-index");
  if (!res.ok) throw new Error("Failed to load public index");
  const body = (await res.json()) as PublicIndexPayload;
  return Array.isArray(body.items) ? body.items : [];
}

export async function fetchReport(id: string): Promise<unknown> {
  const res = await fetch(`/api/reports/${encodeURIComponent(id)}`);
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? "This report is not available.");
  return body;
}

export async function fetchGithubReport(owner: string, repo: string): Promise<unknown> {
  const res = await fetch(`/api/reports/github/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? "This report is not available.");
  return body;
}

export function stageForPayload(payload: Record<string, unknown>): string {
  if (payload.mode === "paste") return STAGE.paste;
  if (payload.mode === "sample") return STAGE.check;
  if (payload.mode === "url" && !isLikelyGithub(typeof payload.url === "string" ? payload.url : "")) return STAGE.fetchUrl;
  return STAGE.fetchGithub;
}

export async function runScan(payload: Record<string, unknown>, onStage?: (message: string) => void): Promise<ScanResponse> {
  const res = await fetch("/api/scan", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/x-ndjson" },
    body: JSON.stringify(payload),
  });
  const type = res.headers.get("content-type") ?? "";
  if (res.ok && type.includes("application/x-ndjson") && res.body) return readScanStream(res.body, onStage);
  const body = (await res.json()) as ScanResponse & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Scan failed (${res.status})`);
  return body;
}

async function readScanStream(body: ReadableStream<Uint8Array>, onStage?: (message: string) => void): Promise<ScanResponse> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: ScanResponse | null = null;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as { type?: string; message?: string; error?: string } & ScanResponse;
      if (event.type === "stage" && event.message) onStage?.(event.message);
      if (event.type === "error") throw new Error(event.error || "Scan failed");
      if (event.type === "result") result = event;
    }
  }
  if (buffer.trim()) {
    const event = JSON.parse(buffer) as { type?: string; error?: string } & ScanResponse;
    if (event.type === "error") throw new Error(event.error || "Scan failed");
    if (event.type === "result") result = event;
  }
  if (!result?.result) throw new Error("Scan failed");
  return result;
}

function isLikelyGithub(value: string): boolean {
  const raw = value.trim();
  if (/github\.com|raw\.githubusercontent\.com/i.test(raw)) return true;
  return !raw.includes("://") && !raw.includes(" ") && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/.test(raw);
}

export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low", "info"];

export function findingKey(finding: Finding): string {
  return finding.id;
}
