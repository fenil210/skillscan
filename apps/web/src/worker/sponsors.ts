import {
  isSponsorTier,
  type ActiveSponsor,
  type SponsorInquiryInput,
  type SponsorTier,
} from "../shared/sponsors.js";
import type { PublicIndexDb } from "./publicIndex.js";

export const INQUIRY_RATE_LIMIT = 5;
export const INQUIRY_RATE_WINDOW_MS = 60 * 60 * 1000;

const CREATE_SPONSORS_SQL = `
CREATE TABLE IF NOT EXISTS sponsors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL,
  url TEXT NOT NULL,
  slot TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT,
  ends_at TEXT,
  created_at TEXT NOT NULL
)
`;

const CREATE_SPONSORS_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS idx_sponsors_active_slot
  ON sponsors (active, slot, created_at)
`;

const CREATE_INQUIRIES_SQL = `
CREATE TABLE IF NOT EXISTS sponsor_inquiries (
  id TEXT PRIMARY KEY,
  company TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  email TEXT NOT NULL,
  tier TEXT NOT NULL CHECK(tier IN ('founding_sponsor', 'pro_ci_waitlist', 'org_waitlist')),
  note TEXT,
  ip_hash TEXT,
  created_at TEXT NOT NULL
)
`;

const CREATE_INQUIRIES_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS idx_sponsor_inquiries_ip_created
  ON sponsor_inquiries (ip_hash, created_at)
`;

const SELECT_ACTIVE_SQL = `
SELECT id, name, tagline, url, slot
FROM sponsors
WHERE active = 1
  AND (starts_at IS NULL OR starts_at = '' OR starts_at <= ?)
  AND (ends_at IS NULL OR ends_at = '' OR ends_at >= ?)
ORDER BY created_at ASC
`;

const COUNT_RECENT_SQL = `
SELECT COUNT(*) AS n
FROM sponsor_inquiries
WHERE ip_hash = ? AND created_at >= ?
`;

const INSERT_INQUIRY_SQL = `
INSERT INTO sponsor_inquiries (id, company, contact_name, email, tier, note, ip_hash, created_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`;

interface SponsorRow {
  id: string;
  name: string;
  tagline: string;
  url: string;
  slot: string;
}

interface CountRow {
  n: number;
}

export class SponsorError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function ensureSponsorSchema(db: PublicIndexDb): Promise<void> {
  await db.prepare(CREATE_SPONSORS_SQL).bind().run();
  await db.prepare(CREATE_SPONSORS_INDEX_SQL).bind().run();
  await db.prepare(CREATE_INQUIRIES_SQL).bind().run();
  await db.prepare(CREATE_INQUIRIES_INDEX_SQL).bind().run();
}

export async function listActiveSponsors(db: PublicIndexDb | undefined, now = new Date()): Promise<ActiveSponsor[]> {
  if (!db) return [];
  try {
    await ensureSponsorSchema(db);
    const stamp = now.toISOString();
    const result = await db.prepare(SELECT_ACTIVE_SQL).bind(stamp, stamp).all<SponsorRow>();
    return (result.results ?? []).map(publicSponsor).filter((item): item is ActiveSponsor => item !== null);
  } catch {
    return [];
  }
}

export function parseInquiryBody(body: unknown): SponsorInquiryInput {
  if (!body || typeof body !== "object") throw new SponsorError("Request body must be JSON", 400);
  const raw = body as Record<string, unknown>;
  const company = requiredText(raw.company, "company", 120);
  const contactName = requiredText(raw.contactName ?? raw.contact_name, "contact name", 80);
  const email = requiredEmail(raw.email);
  if (!isSponsorTier(raw.tier)) {
    throw new SponsorError("tier must be founding_sponsor, pro_ci_waitlist, or org_waitlist", 400);
  }
  const note = optionalText(raw.note, 1000);
  return { company, contactName, email, tier: raw.tier, note };
}

export async function saveSponsorInquiry(
  db: PublicIndexDb | undefined,
  inquiry: SponsorInquiryInput,
  ipHash: string,
  now = new Date(),
): Promise<string> {
  if (!db) throw new SponsorError("Inquiry storage is unavailable", 503);
  await ensureSponsorSchema(db);
  const since = new Date(now.getTime() - INQUIRY_RATE_WINDOW_MS).toISOString();
  const counted = await db.prepare(COUNT_RECENT_SQL).bind(ipHash, since).all<CountRow>();
  const recent = Number(counted.results?.[0]?.n ?? 0);
  if (recent >= INQUIRY_RATE_LIMIT) {
    throw new SponsorError("Too many inquiries from this network. Try again in an hour.", 429);
  }
  const id = crypto.randomUUID();
  await db
    .prepare(INSERT_INQUIRY_SQL)
    .bind(id, inquiry.company, inquiry.contactName, inquiry.email, inquiry.tier, inquiry.note, ipHash, now.toISOString())
    .run();
  return id;
}

export function clientIp(request: Request): string {
  const cf = request.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return "unknown";
}

export async function hashIp(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function publicSponsor(row: SponsorRow): ActiveSponsor | null {
  const name = row.name?.trim() ?? "";
  if (!row.id || !name) return null;
  return {
    id: row.id,
    name,
    tagline: (row.tagline ?? "").trim(),
    url: safeHttpUrl(row.url),
    slot: (row.slot ?? "").trim(),
  };
}

function requiredText(value: unknown, label: string, max: number): string {
  if (typeof value !== "string") throw new SponsorError(`${label} is required`, 400);
  const text = value.trim();
  if (!text) throw new SponsorError(`${label} is required`, 400);
  if (text.length > max) throw new SponsorError(`${label} is too long`, 400);
  return text;
}

function optionalText(value: unknown, max: number): string {
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw new SponsorError("note must be text", 400);
  const text = value.trim();
  if (text.length > max) throw new SponsorError("note is too long", 400);
  return text;
}

function requiredEmail(value: unknown): string {
  const email = requiredText(value, "email", 160).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new SponsorError("email is not valid", 400);
  return email;
}

function safeHttpUrl(value: string): string {
  const raw = value.trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" || url.protocol === "http:") return url.toString();
  } catch {
    return "";
  }
  return "";
}

export type { SponsorTier };
