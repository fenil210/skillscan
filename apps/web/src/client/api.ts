import type { Finding, ScanResult, Severity } from "@skillscan/core";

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
}

export async function fetchSamples(): Promise<SampleMeta[]> {
  const res = await fetch("/api/samples");
  if (!res.ok) throw new Error("Failed to load samples");
  const body = (await res.json()) as { samples: SampleMeta[] };
  return body.samples;
}

export async function runScan(payload: Record<string, unknown>): Promise<ScanResponse> {
  const res = await fetch("/api/scan", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = (await res.json()) as ScanResponse & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Scan failed (${res.status})`);
  return body;
}

export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low", "info"];

export function findingKey(finding: Finding): string {
  return finding.id;
}
