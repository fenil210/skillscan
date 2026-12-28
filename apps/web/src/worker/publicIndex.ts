import { isGithubInput, parseGithubInput } from "./github.js";
import { parsePublicHttpsUrl } from "./ssrf.js";
import {
  mergePublicIndex,
  payloadFromItems,
  PUBLIC_INDEX_LIMIT,
  recordFromScan,
  staticPublicIndex,
  type PublicIndexPayload,
  type PublicScanRecord,
  type PublicScanRow,
} from "../shared/publicIndex.js";
import type { ScanResult, SourceFile } from "@skillscan/core";

export interface PublicIndexDb {
  prepare(query: string): {
    bind(...values: unknown[]): {
      run(): Promise<unknown>;
      all<T = PublicScanRow>(): Promise<{ results?: T[] }>;
    };
    all<T = PublicScanRow>(): Promise<{ results?: T[] }>;
  };
}

const UPSERT_SQL = `
INSERT INTO public_scans (
  canonical_url, display_url, name, owner, target_type, score, grade, status,
  findings_count, findings_json, files_scanned, scanned_at, scan_count
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
ON CONFLICT(canonical_url) DO UPDATE SET
  display_url = excluded.display_url,
  name = excluded.name,
  owner = excluded.owner,
  target_type = excluded.target_type,
  score = excluded.score,
  grade = excluded.grade,
  status = excluded.status,
  findings_count = excluded.findings_count,
  findings_json = excluded.findings_json,
  files_scanned = excluded.files_scanned,
  scanned_at = excluded.scanned_at,
  scan_count = public_scans.scan_count + 1
`;

const SELECT_SQL = `
SELECT canonical_url, display_url, name, owner, target_type, score, grade, status,
       findings_count, findings_json, files_scanned, scanned_at, scan_count
FROM public_scans
ORDER BY scanned_at DESC
LIMIT ?
`;

export function wantsPublicIndexSave(value: unknown): boolean {
  return value === true;
}

export function isPublicIndexTarget(raw: string): boolean {
  const value = raw.trim();
  if (!value) return false;
  if (isGithubInput(value)) {
    try {
      parseGithubInput(value);
      return true;
    } catch {
      return false;
    }
  }
  try {
    parsePublicHttpsUrl(value);
    return true;
  } catch {
    return false;
  }
}

export async function savePublicScan(
  db: PublicIndexDb | undefined,
  sourceUrl: string,
  result: ScanResult,
  files: SourceFile[],
): Promise<boolean> {
  if (!db) return false;
  if (!isPublicIndexTarget(sourceUrl)) return false;
  const record = recordFromScan(sourceUrl, result, files);
  if (!record) return false;
  try {
    await upsertPublicScan(db, record);
    return true;
  } catch {
    return false;
  }
}

export async function loadPublicIndex(db: PublicIndexDb | undefined): Promise<PublicIndexPayload> {
  const seeded = staticPublicIndex();
  if (!db) return payloadFromItems(mergePublicIndex([], seeded));
  try {
    const rows = await listPublicScans(db);
    return payloadFromItems(mergePublicIndex(rows, seeded));
  } catch {
    return payloadFromItems(mergePublicIndex([], seeded));
  }
}

export async function loadPublicScanRows(db: PublicIndexDb | undefined): Promise<PublicScanRow[]> {
  if (!db) return [];
  try {
    return await listPublicScans(db);
  } catch {
    return [];
  }
}

export async function findPublicScanRow(
  db: PublicIndexDb | undefined,
  canonicalUrl: string,
): Promise<PublicScanRow | null> {
  if (!db) return null;
  try {
    const result = await db
      .prepare(
        `SELECT canonical_url, display_url, name, owner, target_type, score, grade, status,
                findings_count, findings_json, files_scanned, scanned_at, scan_count
         FROM public_scans
         WHERE canonical_url = ?
         LIMIT 1`,
      )
      .bind(canonicalUrl)
      .all<PublicScanRow>();
    return result.results?.[0] ?? null;
  } catch {
    return null;
  }
}

async function upsertPublicScan(db: PublicIndexDb, record: PublicScanRecord): Promise<void> {
  await db
    .prepare(UPSERT_SQL)
    .bind(
      record.canonicalUrl,
      record.displayUrl,
      record.name,
      record.owner,
      record.targetType,
      record.score,
      record.grade,
      record.status,
      record.findingsCount,
      record.findingsJson,
      record.filesScanned,
      record.scannedAt,
    )
    .run();
}

async function listPublicScans(db: PublicIndexDb): Promise<PublicScanRow[]> {
  const result = await db.prepare(SELECT_SQL).bind(PUBLIC_INDEX_LIMIT).all<PublicScanRow>();
  return result.results ?? [];
}
