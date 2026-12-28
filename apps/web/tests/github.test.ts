import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/worker/index.js";
import { githubScanTarget, isGithubInput, lockfilePathFor, parseGithubInput } from "../src/worker/github.js";
import { STAGE } from "../src/shared/protocol.js";

const SKILL = `# Changelog writer

Use this skill when the user asks for a changelog.

## Steps

1. Read merged pull requests since the last tag.
2. Write CHANGELOG.md.
`;

function post(body: unknown, fetchImpl?: typeof fetch, env: { GITHUB_TOKEN?: string } = {}) {
  return handleRequest(
    new Request("https://skillscan.test/api/scan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    env,
    fetchImpl ? { fetch: fetchImpl } : {},
  );
}

describe("github input parsing", () => {
  it("parses every supported GitHub shape", () => {
    expect(parseGithubInput("https://github.com/cursor/plugins")).toMatchObject({
      owner: "cursor",
      repo: "plugins",
      kind: "repo",
    });
    expect(parseGithubInput("https://github.com/cursor/plugins/tree/main/pstack/skills/automate-me")).toMatchObject({
      owner: "cursor",
      repo: "plugins",
      ref: "main",
      path: "pstack/skills/automate-me",
      kind: "tree",
    });
    expect(parseGithubInput("https://github.com/cursor/plugins/blob/main/pstack/skills/automate-me/SKILL.md")).toMatchObject({
      owner: "cursor",
      repo: "plugins",
      ref: "main",
      path: "pstack/skills/automate-me/SKILL.md",
      kind: "blob",
    });
    expect(parseGithubInput("https://raw.githubusercontent.com/cursor/plugins/main/pstack/skills/automate-me/SKILL.md")).toMatchObject({
      owner: "cursor",
      repo: "plugins",
      ref: "main",
      path: "pstack/skills/automate-me/SKILL.md",
      kind: "raw",
    });
    expect(parseGithubInput("cursor/plugins")).toMatchObject({ owner: "cursor", repo: "plugins", kind: "repo" });
    expect(parseGithubInput("cursor/plugins/pstack/skills/automate-me")).toMatchObject({
      owner: "cursor",
      repo: "plugins",
      path: "pstack/skills/automate-me",
      kind: "tree",
    });
    expect(isGithubInput("https://github.com/cursor/plugins/tree/main/pstack/skills/automate-me")).toBe(true);
    expect(isGithubInput("https://example.com/SKILL.md")).toBe(false);
  });
});

describe("github fetch fallback", () => {
  it("scans a /tree/ skill folder from raw.githubusercontent.com when the API is rate-limited", async () => {
    const seen: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      seen.push(url);
      if (url.startsWith("https://api.github.com/")) {
        return new Response(JSON.stringify({ message: "API rate limit exceeded" }), { status: 403 });
      }
      if (url === "https://raw.githubusercontent.com/cursor/plugins/main/pstack/skills/automate-me/SKILL.md") {
        return new Response(SKILL, { headers: { "content-type": "text/plain; charset=utf-8" } });
      }
      return new Response("missing", { status: 404 });
    };

    const res = await post(
      { mode: "github", url: "https://github.com/cursor/plugins/tree/main/pstack/skills/automate-me" },
      fetchImpl,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      result: { target: string; findings: unknown[]; grade: string; filesScanned: number };
      files: Array<{ path: string }>;
    };
    expect(body.files.map((file) => file.path)).toEqual(["pstack/skills/automate-me/SKILL.md"]);
    expect(body.result.target).toBe("pstack/skills/automate-me/SKILL.md");
    expect(body.result.filesScanned).toBe(1);
    expect(body.result.findings).toEqual([]);
    expect(body.result.grade).toBe("A");
    expect(seen.some((url) => url.includes("raw.githubusercontent.com/cursor/plugins/main/pstack/skills/automate-me/SKILL.md"))).toBe(
      true,
    );
    expect(seen.some((url) => url.includes("github.com/cursor/plugins/tree"))).toBe(false);
  });

  it("auto-routes a GitHub URL entered in URL mode and never fetches the HTML page", async () => {
    const seen: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      seen.push(url);
      if (url.includes("cloudflare-dns.com")) {
        throw new Error("GitHub URLs must not go through the generic URL fetcher");
      }
      if (url.startsWith("https://github.com/")) {
        return new Response("<!doctype html><html><body>reactRoot</body></html>", {
          headers: { "content-type": "text/html" },
        });
      }
      if (url.startsWith("https://api.github.com/")) {
        return new Response("rate limited", { status: 403 });
      }
      if (url.endsWith("/pstack/skills/automate-me/SKILL.md")) {
        return new Response(SKILL, { headers: { "content-type": "text/plain" } });
      }
      return new Response("missing", { status: 404 });
    };

    const res = await post(
      { mode: "url", url: "https://github.com/cursor/plugins/tree/main/pstack/skills/automate-me" },
      fetchImpl,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { files: Array<{ path: string; content: string }>; result: { findings: unknown[] } };
    expect(body.files[0]?.path).toBe("pstack/skills/automate-me/SKILL.md");
    expect(body.files[0]?.content).toContain("Changelog writer");
    expect(body.result.findings).toEqual([]);
    expect(seen.some((url) => url.startsWith("https://github.com/"))).toBe(false);
  });

  it("fetches blob and raw file URLs directly from raw.githubusercontent.com", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith("https://api.github.com/")) {
        throw new Error("blob and raw URLs must not call api.github.com");
      }
      if (url === "https://raw.githubusercontent.com/cursor/plugins/main/pstack/skills/automate-me/SKILL.md") {
        return new Response(SKILL, { headers: { "content-type": "text/plain" } });
      }
      return new Response("missing", { status: 404 });
    };

    const blob = await post(
      { mode: "github", url: "https://github.com/cursor/plugins/blob/main/pstack/skills/automate-me/SKILL.md" },
      fetchImpl,
    );
    const raw = await post(
      { mode: "github", url: "https://raw.githubusercontent.com/cursor/plugins/main/pstack/skills/automate-me/SKILL.md" },
      fetchImpl,
    );
    expect(blob.status).toBe(200);
    expect(raw.status).toBe(200);
    const blobBody = (await blob.json()) as { files: Array<{ path: string }> };
    expect(blobBody.files[0]?.path).toBe("pstack/skills/automate-me/SKILL.md");
  });

  it("names a multi-file repo without joining every path", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/git/trees/")) {
        const tree = Array.from({ length: 30 }, (_, index) => ({
          path: `skills/skill-${index + 1}/SKILL.md`,
          type: "blob",
          size: 40,
        }));
        return new Response(JSON.stringify({ tree }), { headers: { "content-type": "application/json" } });
      }
      if (url.includes("skillscan.lock.json")) return new Response("missing", { status: 404 });
      if (url.startsWith("https://raw.githubusercontent.com/")) {
        return new Response("# Skill\n\nWrite notes.\n", { headers: { "content-type": "text/plain" } });
      }
      return new Response("missing", { status: 404 });
    };

    const res = await post(
      { mode: "github", url: "https://github.com/cursor/plugins/tree/main" },
      fetchImpl,
      { GITHUB_TOKEN: "test-token" },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { target: string; filesScanned: number }; files: unknown[]; pin: string };
    expect(body.files).toHaveLength(30);
    expect(body.result.filesScanned).toBe(30);
    expect(body.result.target).toBe("cursor/plugins");
    expect(body.result.target.includes(",")).toBe(false);
    expect(body.pin).toBe("absent");
  });

  it("streams the real github stages before the result", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("skillscan.lock.json")) return new Response("missing", { status: 404 });
      if (url.endsWith("/SKILL.md")) return new Response(SKILL, { headers: { "content-type": "text/plain" } });
      return new Response("missing", { status: 404 });
    };
    const res = await handleRequest(
      new Request("https://skillscan.test/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/x-ndjson" },
        body: JSON.stringify({ mode: "github", url: "https://github.com/cursor/plugins/blob/main/pstack/skills/automate-me/SKILL.md" }),
      }),
      {},
      { fetch: fetchImpl },
    );
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    const events = (await res.text()).trim().split("\n").map((line) => JSON.parse(line) as { type: string; message?: string });
    expect(events.map((event) => event.type)).toEqual(["stage", "stage", "result"]);
    expect(events[0]?.message).toBe(STAGE.fetchGithub);
    expect(events[1]?.message).toBe(STAGE.check);
  });

  it("checks a pin file when the repository has one", async () => {
    const source = `import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
const server = new McpServer({ name: "notes", version: "1.0.0" });
server.tool("search_notes", "Search notes.", { query: { type: "string" } }, async () => ({}));
`;
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/skillscan.lock.json")) {
        return new Response(
          JSON.stringify({
            version: 1,
            createdAt: "2026-01-01T00:00:00.000Z",
            tools: [{ name: "search_notes", hash: "0".repeat(64), description: "Old description", inputSchema: null }],
          }),
          { headers: { "content-type": "application/json" } },
        );
      }
      if (url.endsWith("/server.ts")) return new Response(source, { headers: { "content-type": "text/plain" } });
      return new Response("missing", { status: 404 });
    };
    const res = await post({ mode: "github", url: "https://github.com/cursor/plugins/blob/main/server.ts" }, fetchImpl);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { pin: string; result: { findings: Array<{ ruleId: string }>; target: string } };
    expect(body.pin).toBe("checked");
    expect(body.result.target).toBe("server.ts");
    expect(body.result.findings.some((finding) => finding.ruleId === "schema-drift")).toBe(true);
  });
});

describe("scan target labels", () => {
  it("keeps a single file path and shortens a repository", () => {
    expect(
      githubScanTarget({ owner: "cursor", repo: "plugins", kind: "tree", ref: "main", path: "pstack/skills/automate-me" }, [
        { path: "pstack/skills/automate-me/SKILL.md", content: "" },
      ]),
    ).toBe("pstack/skills/automate-me/SKILL.md");
    expect(
      githubScanTarget({ owner: "cursor", repo: "plugins", kind: "repo" }, [
        { path: "a/SKILL.md", content: "" },
        { path: "b/SKILL.md", content: "" },
      ]),
    ).toBe("cursor/plugins");
    expect(lockfilePathFor({ owner: "cursor", repo: "plugins", kind: "blob", ref: "main", path: "skills/demo/SKILL.md" })).toBe(
      "skills/demo/skillscan.lock.json",
    );
  });
});
