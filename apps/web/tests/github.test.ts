import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/worker/index.js";
import { isGithubInput, parseGithubInput } from "../src/worker/github.js";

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
});
