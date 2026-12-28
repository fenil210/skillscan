import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/worker/index.js";
import type { PublicIndexDb } from "../src/worker/publicIndex.js";
import { supportedByLine } from "../src/shared/sponsors.js";

interface SponsorRow {
  id: string;
  name: string;
  tagline: string;
  url: string;
  slot: string;
  active: number;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
}

interface InquiryRow {
  id: string;
  company: string;
  contact_name: string;
  email: string;
  tier: string;
  note: string;
  ip_hash: string;
  created_at: string;
}

class MemorySponsorsDb implements PublicIndexDb {
  sponsors: SponsorRow[] = [];
  inquiries: InquiryRow[] = [];

  prepare(query: string) {
    const sql = query.replace(/\s+/g, " ").trim();
    return {
      bind: (...values: unknown[]) => ({
        run: async () => {
          this.exec(sql, values);
          return { success: true };
        },
        all: async <T>() => ({ results: this.exec(sql, values) as T[] }),
      }),
      all: async <T>() => ({ results: this.exec(sql, []) as T[] }),
    };
  }

  private exec(sql: string, values: unknown[]): unknown[] {
    if (sql.startsWith("CREATE TABLE") || sql.startsWith("CREATE INDEX")) return [];
    if (sql.startsWith("SELECT id, name, tagline, url, slot FROM sponsors")) {
      const now = String(values[0] ?? "");
      return this.sponsors
        .filter((row) => row.active === 1)
        .filter((row) => !row.starts_at || row.starts_at <= now)
        .filter((row) => !row.ends_at || row.ends_at >= now)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map(({ id, name, tagline, url, slot }) => ({ id, name, tagline, url, slot }));
    }
    if (sql.startsWith("SELECT COUNT(*) AS n FROM sponsor_inquiries")) {
      const ipHash = String(values[0] ?? "");
      const since = String(values[1] ?? "");
      const n = this.inquiries.filter((row) => row.ip_hash === ipHash && row.created_at >= since).length;
      return [{ n }];
    }
    if (sql.startsWith("INSERT INTO sponsor_inquiries")) {
      const [id, company, contact_name, email, tier, note, ip_hash, created_at] = values as [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
      ];
      this.inquiries.push({ id, company, contact_name, email, tier, note, ip_hash, created_at });
      return [];
    }
    throw new Error(`Unhandled SQL: ${sql}`);
  }
}

function getActive(db?: MemorySponsorsDb) {
  return handleRequest(new Request("https://skillscan.test/api/sponsors/active"), db ? { DB: db } : {});
}

function postInquiry(body: unknown, db?: MemorySponsorsDb, ip = "203.0.113.10") {
  return handleRequest(
    new Request("https://skillscan.test/api/sponsor-inquiries", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": ip },
      body: JSON.stringify(body),
    }),
    db ? { DB: db } : {},
  );
}

describe("GET /api/sponsors/active", () => {
  it("returns an empty array when no DB is bound", async () => {
    const res = await getActive();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it("returns an empty array when the sponsors table has no active rows", async () => {
    const db = new MemorySponsorsDb();
    db.sponsors.push({
      id: "paused",
      name: "Paused Co",
      tagline: "Should stay hidden",
      url: "https://example.com",
      slot: "founding",
      active: 0,
      starts_at: null,
      ends_at: null,
      created_at: "2026-12-01T00:00:00.000Z",
    });
    const res = await getActive(db);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it("returns active sponsors that are inside their date window", async () => {
    const db = new MemorySponsorsDb();
    db.sponsors.push({
      id: "acme",
      name: "Acme Tools",
      tagline: "MCP hosting for agent teams",
      url: "https://acme.example",
      slot: "founding",
      active: 1,
      starts_at: "2026-01-01T00:00:00.000Z",
      ends_at: "2027-01-01T00:00:00.000Z",
      created_at: "2026-12-01T00:00:00.000Z",
    });
    const res = await getActive(db);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      {
        id: "acme",
        name: "Acme Tools",
        tagline: "MCP hosting for agent teams",
        url: "https://acme.example/",
        slot: "founding",
      },
    ]);
  });
});

describe("POST /api/sponsor-inquiries", () => {
  it("stores a valid inquiry and returns ok with an id", async () => {
    const db = new MemorySponsorsDb();
    const res = await postInquiry(
      {
        company: "Northwind",
        contactName: "Ada Lovelace",
        email: "Ada@Example.com",
        tier: "pro_ci_waitlist",
        note: "Need private repo rescans.",
      },
      db,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; id: string };
    expect(body.ok).toBe(true);
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(db.inquiries).toHaveLength(1);
    expect(db.inquiries[0]?.email).toBe("ada@example.com");
    expect(db.inquiries[0]?.tier).toBe("pro_ci_waitlist");
    expect(db.inquiries[0]?.ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(db.inquiries[0]?.ip_hash).not.toContain("203.0.113.10");
  });

  it("rejects a missing email and an unknown tier", async () => {
    const db = new MemorySponsorsDb();
    const missing = await postInquiry(
      { company: "Northwind", contactName: "Ada Lovelace", tier: "founding_sponsor" },
      db,
    );
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { error: string }).error).toMatch(/email/i);

    const badTier = await postInquiry(
      {
        company: "Northwind",
        contactName: "Ada Lovelace",
        email: "ada@example.com",
        tier: "billboard",
      },
      db,
    );
    expect(badTier.status).toBe(400);
    expect(((await badTier.json()) as { error: string }).error).toMatch(/tier/i);
    expect(db.inquiries).toHaveLength(0);
  });
});

describe("supported by copy", () => {
  it("joins the name and tagline with a hyphen", () => {
    expect(supportedByLine("Acme Tools", "MCP hosting for agent teams")).toBe(
      "Supported by Acme Tools - MCP hosting for agent teams",
    );
  });
});
