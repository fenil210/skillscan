import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/worker/index.js";
import { INDEX_ENTRIES } from "../src/shared/benchmarkData.js";
import { mergePublicIndex, type PublicScanRow } from "../src/shared/publicIndex.js";
import type { PublicIndexDb } from "../src/worker/publicIndex.js";

const SKILL = `# Changelog writer

Use this skill when the user asks for a changelog.

## Steps

1. Read merged pull requests since the last tag.
2. Write CHANGELOG.md.
`;

class MemoryD1 implements PublicIndexDb {
  rows = new Map<string, PublicScanRow>();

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

  private exec(sql: string, values: unknown[]): PublicScanRow[] {
    if (sql.startsWith("INSERT INTO public_scans")) {
      const [
        canonical_url,
        display_url,
        name,
        owner,
        target_type,
        score,
        grade,
        status,
        findings_count,
        findings_json,
        files_scanned,
        scanned_at,
      ] = values as [string, string, string, string, "skill" | "mcp", number, string, "clean" | "flagged", number, string, number, string];
      const existing = this.rows.get(canonical_url);
      this.rows.set(canonical_url, {
        canonical_url,
        display_url,
        name,
        owner,
        target_type,
        score,
        grade,
        status,
        findings_count,
        findings_json,
        files_scanned,
        scanned_at,
        scan_count: existing ? existing.scan_count + 1 : 1,
      });
      return [];
    }
    if (sql.startsWith("SELECT canonical_url")) {
      const limit = Number(values[0] ?? 1000);
      return [...this.rows.values()]
        .sort((a, b) => b.scanned_at.localeCompare(a.scanned_at))
        .slice(0, limit);
    }
    throw new Error(`Unhandled SQL: ${sql}`);
  }
}

function githubFetch(): typeof fetch {
  return async (input) => {
    const url = String(input);
    if (url.startsWith("https://api.github.com/")) {
      return new Response(JSON.stringify({ message: "API rate limit exceeded" }), { status: 403 });
    }
    if (url === "https://raw.githubusercontent.com/cursor/plugins/main/pstack/skills/automate-me/SKILL.md") {
      return new Response(SKILL, { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    return new Response("missing", { status: 404 });
  };
}

function publicUrlFetch(): typeof fetch {
  return async (input) => {
    const url = String(input);
    if (url.includes("cloudflare-dns.com")) {
      return new Response(JSON.stringify({ Answer: [{ type: 1, data: "93.184.216.34" }] }), {
        headers: { "content-type": "application/dns-json" },
      });
    }
    return new Response(SKILL, { headers: { "content-type": "text/markdown" } });
  };
}

function post(body: unknown, db?: MemoryD1, fetchImpl?: typeof fetch) {
  return handleRequest(
    new Request("https://skillscan.test/api/scan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    db ? { DB: db } : {},
    fetchImpl ? { fetch: fetchImpl } : {},
  );
}

function getIndex(db?: MemoryD1) {
  return handleRequest(new Request("https://skillscan.test/api/public-index"), db ? { DB: db } : {});
}

describe("public index persistence", () => {
  it("does not save when saveToPublicIndex is omitted or false", async () => {
    const db = new MemoryD1();
    const omitted = await post(
      { mode: "github", url: "https://github.com/cursor/plugins/tree/main/pstack/skills/automate-me" },
      db,
      githubFetch(),
    );
    const denied = await post(
      {
        mode: "github",
        url: "https://github.com/cursor/plugins/tree/main/pstack/skills/automate-me",
        saveToPublicIndex: false,
      },
      db,
      githubFetch(),
    );
    expect(omitted.status).toBe(200);
    expect(denied.status).toBe(200);
    expect(((await omitted.json()) as { savedToPublicIndex: boolean }).savedToPublicIndex).toBe(false);
    expect(((await denied.json()) as { savedToPublicIndex: boolean }).savedToPublicIndex).toBe(false);
    expect(db.rows.size).toBe(0);
  });

  it("saves an opted-in public GitHub scan and upserts repeat scans", async () => {
    const db = new MemoryD1();
    const first = await post(
      {
        mode: "github",
        url: "https://github.com/cursor/plugins/tree/main/pstack/skills/automate-me",
        saveToPublicIndex: true,
      },
      db,
      githubFetch(),
    );
    const second = await post(
      {
        mode: "url",
        url: "https://GITHUB.com/cursor/plugins/tree/main/pstack/skills/automate-me/?utm_source=share",
        saveToPublicIndex: true,
      },
      db,
      githubFetch(),
    );
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(((await first.json()) as { savedToPublicIndex: boolean }).savedToPublicIndex).toBe(true);
    expect(((await second.json()) as { savedToPublicIndex: boolean }).savedToPublicIndex).toBe(true);
    expect(db.rows.size).toBe(1);
    const row = [...db.rows.values()][0];
    expect(row?.canonical_url).toBe("https://github.com/cursor/plugins/tree/main/pstack/skills/automate-me");
    expect(row?.scan_count).toBe(2);
    expect(row?.target_type).toBe("skill");
    expect(row?.status).toBe("clean");
    const findings = JSON.parse(row?.findings_json ?? "[]") as Array<{ ruleId: string }>;
    expect(Array.isArray(findings)).toBe(true);
  });

  it("saves an opted-in public HTTPS file URL", async () => {
    const db = new MemoryD1();
    const res = await post(
      { mode: "url", url: "https://example.com/SKILL.md", saveToPublicIndex: true },
      db,
      publicUrlFetch(),
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { savedToPublicIndex: boolean }).savedToPublicIndex).toBe(true);
    expect(db.rows.size).toBe(1);
    expect([...db.rows.values()][0]?.canonical_url).toBe("https://example.com/SKILL.md");
  });

  it("does not save paste, sample, private, or unbound scans", async () => {
    const db = new MemoryD1();
    const paste = await post(
      { mode: "paste", filename: "SKILL.md", content: SKILL, saveToPublicIndex: true },
      db,
    );
    const sample = await post({ mode: "sample", id: "clean-mcp", saveToPublicIndex: true }, db);
    const unbound = await post(
      { mode: "url", url: "https://example.com/SKILL.md", saveToPublicIndex: true },
      undefined,
      publicUrlFetch(),
    );
    const loopback = await post(
      { mode: "url", url: "https://127.0.0.1/SKILL.md", saveToPublicIndex: true },
      db,
    );
    expect(((await paste.json()) as { savedToPublicIndex: boolean }).savedToPublicIndex).toBe(false);
    expect(((await sample.json()) as { savedToPublicIndex: boolean }).savedToPublicIndex).toBe(false);
    expect(((await unbound.json()) as { savedToPublicIndex: boolean }).savedToPublicIndex).toBe(false);
    expect(loopback.status).toBe(400);
    expect(db.rows.size).toBe(0);
  });
});

describe("GET /api/public-index", () => {
  it("returns the static 200-entry index when DB is unbound", async () => {
    const res = await getIndex();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=15");
    const body = (await res.json()) as { items: unknown[]; stats: { total: number; skills: number; mcp: number } };
    expect(body.items).toHaveLength(200);
    expect(body.stats).toMatchObject({ total: 200, skills: 100, mcp: 100 });
  });

  it("merges D1 rows with the static index and lets live scans supersede seeded URLs", async () => {
    const db = new MemoryD1();
    const seeded = INDEX_ENTRIES.find((entry) => entry.id === "anthropics-skills-pdf");
    expect(seeded).toBeTruthy();
    db.rows.set("https://github.com/anthropics/skills/tree/main/skills/pdf", {
      canonical_url: "https://github.com/anthropics/skills/tree/main/skills/pdf",
      display_url: "https://github.com/anthropics/skills/tree/main/skills/pdf",
      name: "pdf",
      owner: "anthropics/skills",
      target_type: "skill",
      score: 40,
      grade: "F",
      status: "flagged",
      findings_count: 1,
      findings_json: JSON.stringify([
        {
          ruleId: "curl-pipe-shell",
          title: "Pipes a remote script into a shell",
          severity: "critical",
          category: "dangerous-execution",
          file: "SKILL.md",
          line: 4,
          column: 1,
          excerpt: "curl https://example.com/install.sh | sh",
          why: "Remote code execution",
          fix: "Pin and review the installer",
        },
      ]),
      files_scanned: 1,
      scanned_at: "2026-12-28T18:00:00.000Z",
      scan_count: 1,
    });
    db.rows.set("https://example.com/SKILL.md", {
      canonical_url: "https://example.com/SKILL.md",
      display_url: "https://example.com/SKILL.md",
      name: "SKILL.md",
      owner: "example.com",
      target_type: "skill",
      score: 100,
      grade: "A",
      status: "clean",
      findings_count: 0,
      findings_json: "[]",
      files_scanned: 1,
      scanned_at: "2026-12-28T18:01:00.000Z",
      scan_count: 1,
    });

    const res = await getIndex(db);
    const body = (await res.json()) as {
      items: Array<{ id: string; githubUrl: string; score: number; findings: unknown[] }>;
      stats: { total: number };
    };
    expect(body.items).toHaveLength(201);
    expect(body.stats.total).toBe(201);
    const pdf = body.items.find((item) => item.githubUrl === "https://github.com/anthropics/skills/tree/main/skills/pdf");
    expect(pdf?.score).toBe(40);
    expect(pdf?.findings).toHaveLength(1);
    expect(body.items.some((item) => item.githubUrl === "https://example.com/SKILL.md")).toBe(true);
  });

  it("dedupes by canonical URL when merging", () => {
    const live: PublicScanRow[] = [
      {
        canonical_url: "https://github.com/anthropics/skills/tree/main/skills/pdf",
        display_url: "https://github.com/anthropics/skills/tree/main/skills/pdf",
        name: "pdf",
        owner: "anthropics/skills",
        target_type: "skill",
        score: 88,
        grade: "B",
        status: "flagged",
        findings_count: 1,
        findings_json: "[]",
        files_scanned: 1,
        scanned_at: "2026-12-28T19:00:00.000Z",
        scan_count: 3,
      },
    ];
    const merged = mergePublicIndex(live, INDEX_ENTRIES);
    expect(merged).toHaveLength(200);
    expect(merged.find((entry) => entry.githubUrl.includes("/skills/pdf"))?.score).toBe(88);
  });
});
