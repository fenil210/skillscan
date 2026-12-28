import { parseLockfile, scanFiles, type Lockfile, type SourceFile } from "@skillscan/core";
import { canonicalizePublicUrl } from "../shared/canonicalUrl.js";
import { fetchGithubFiles, fetchGithubLockfile, githubScanTarget, isGithubInput, parseGithubInput } from "./github.js";
import { findPublicScanRow, savePublicScan, type PublicIndexDb } from "./publicIndex.js";
import { findReportById, publicReportPayload, type ScanReport } from "./reports.js";

export const RESCAN_COOLDOWN_MS = 5 * 60 * 1000;

export async function rescanReport(
  id: string,
  env: { DB?: PublicIndexDb; GITHUB_TOKEN?: string },
  fetchImpl: typeof fetch,
): Promise<Response> {
  const report = await findReportById(env.DB, id);
  if (!report) return json({ error: "Not found" }, 404);
  if (!isGithubInput(report.source) && !isGithubInput(report.canonicalUrl)) {
    return json({ error: "Only indexed GitHub reports can be rescanned" }, 400);
  }

  const cooling = await cooldownResponse(env.DB, report);
  if (cooling) return cooling;

  let parsed;
  try {
    parsed = parseGithubInput(isGithubInput(report.source) ? report.source : report.canonicalUrl);
  } catch (error) {
    const message = error instanceof Error ? error.message : "GitHub URL is not valid";
    return json({ error: message }, 400);
  }

  let files: SourceFile[] = [];
  let lockText: string | null = null;
  try {
    [files, lockText] = await Promise.all([
      fetchGithubFiles(parsed, fetchImpl, { token: env.GITHUB_TOKEN }),
      fetchGithubLockfile(parsed, fetchImpl, { token: env.GITHUB_TOKEN }),
    ]);
  } catch (error) {
    const message = error instanceof Error ? error.message : "GitHub URL is not valid";
    return json({ error: message }, 400);
  }
  if (files.length === 0) return json({ error: "No scannable skill, MCP, or source files found at that GitHub location" }, 404);

  const lockfile = readLockfile(lockText);
  const result = await scanFiles(files, { target: githubScanTarget(parsed, files), lockfile });
  const saved = await savePublicScan(env.DB, report.source, result, files);
  if (!saved) return json({ error: "Could not update the stored report" }, 500);

  await markCooldown(report.id);
  const updated = await findReportById(env.DB, report.id);
  if (!updated) return json({ error: "Not found" }, 404);
  return json(publicReportPayload(updated));
}

async function cooldownResponse(db: PublicIndexDb | undefined, report: ScanReport): Promise<Response | null> {
  const cached = await readCooldown(report.id);
  if (cached) {
    return json({ error: "Rescan cooldown active", retryAfterSeconds: cached }, 429, { "retry-after": String(cached) });
  }
  const canonical = canonicalizePublicUrl(report.canonicalUrl) ?? report.canonicalUrl;
  const row = await findPublicScanRow(db, canonical);
  if (!row) return null;
  const scanned = Date.parse(row.scanned_at);
  if (!Number.isFinite(scanned)) return null;
  const elapsed = Date.now() - scanned;
  if (elapsed >= RESCAN_COOLDOWN_MS) return null;
  const retryAfterSeconds = Math.max(1, Math.ceil((RESCAN_COOLDOWN_MS - elapsed) / 1000));
  return json({ error: "Rescan cooldown active", retryAfterSeconds }, 429, { "retry-after": String(retryAfterSeconds) });
}

async function markCooldown(id: string): Promise<void> {
  const cache = defaultCache();
  if (!cache) return;
  try {
    await cache.put(cooldownKey(id), new Response(String(Date.now())));
  } catch {
    // Cache API is optional in local tests.
  }
}

async function readCooldown(id: string): Promise<number | null> {
  const cache = defaultCache();
  if (!cache) return null;
  try {
    const hit = await cache.match(cooldownKey(id));
    if (!hit) return null;
    const marked = Number(await hit.text());
    if (!Number.isFinite(marked)) return null;
    const elapsed = Date.now() - marked;
    if (elapsed >= RESCAN_COOLDOWN_MS) return null;
    return Math.max(1, Math.ceil((RESCAN_COOLDOWN_MS - elapsed) / 1000));
  } catch {
    return null;
  }
}

function cooldownKey(id: string): Request {
  return new Request(`https://skillscan.internal/rescan-cooldown/${encodeURIComponent(id)}`);
}

function defaultCache(): Cache | undefined {
  try {
    return caches.default;
  } catch {
    return undefined;
  }
}

function readLockfile(lockText: string | null): Lockfile | undefined {
  if (lockText === null) return undefined;
  try {
    return parseLockfile(lockText);
  } catch {
    return undefined;
  }
}

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "access-control-allow-headers": "content-type",
      ...extraHeaders,
    },
  });
}
