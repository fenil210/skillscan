import { scanFiles, toMarkdown, toSarif, type SourceFile } from "@skillscan/core";
import { fetchGithubFiles, isGithubInput, parseGithubInput } from "./github.js";
import { SAMPLES } from "./samples.js";
import { fetchSafe, SsrfError } from "./ssrf.js";

export interface Env {
  ASSETS?: { fetch: typeof fetch };
  GITHUB_TOKEN?: string;
}

export interface HandlerDeps {
  fetch?: typeof fetch;
}

const MAX_PASTE_BYTES = 400_000;
const MAX_URL_BYTES = 400_000;
const HTML_ERROR =
  "That URL returned an HTML webpage. Pass a GitHub repo, folder, or file URL, or a raw file URL.";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
};

export async function handleRequest(request: Request, env: Env = {}, deps: HandlerDeps = {}): Promise<Response> {
  const fetchImpl = deps.fetch ?? fetch;
  const url = new URL(request.url);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  try {
    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({ ok: true, service: "skillscan", time: new Date().toISOString() });
    }
    if (url.pathname === "/api/samples" && request.method === "GET") {
      return json({
        samples: SAMPLES.map(({ id, name, summary, filename }) => ({ id, name, summary, filename })),
      });
    }
    if (url.pathname === "/api/scan" && request.method === "POST") {
      return await handleScan(request, env, fetchImpl);
    }
    if (url.pathname.startsWith("/api/")) {
      return json({ error: "Not found" }, 404);
    }
  } catch (error) {
    const status = error instanceof SsrfError ? 400 : 500;
    const message = error instanceof Error ? error.message : "Scan failed";
    return json({ error: message }, status);
  }

  if (env.ASSETS) return env.ASSETS.fetch(request);
  return new Response("skillscan web", { status: 200 });
}

async function handleScan(request: Request, env: Env, fetchImpl: typeof fetch): Promise<Response> {
  const body = (await request.json()) as Record<string, unknown>;
  const mode = body.mode;
  let files: SourceFile[] = [];
  let target = "paste";

  if (mode === "paste") {
    const filename = typeof body.filename === "string" && body.filename.trim() ? body.filename.trim() : "paste.txt";
    const content = typeof body.content === "string" ? body.content : "";
    if (!content) return json({ error: "content is required" }, 400);
    if (content.length > MAX_PASTE_BYTES) return json({ error: "content exceeds size limit" }, 413);
    files = [{ path: filename, content }];
    target = filename;
  } else if (mode === "sample") {
    const id = typeof body.id === "string" ? body.id : "";
    const sample = SAMPLES.find((item) => item.id === id);
    if (!sample) return json({ error: "unknown sample" }, 404);
    files = [{ path: sample.filename, content: sample.content }];
    target = sample.name;
  } else if (mode === "github" || mode === "url") {
    const raw = typeof body.url === "string" ? body.url.trim() : "";
    if (!raw) return json({ error: "url is required" }, 400);
    if (isGithubInput(raw)) {
      try {
        const parsed = parseGithubInput(raw);
        files = await fetchGithubFiles(parsed, fetchImpl, { token: env.GITHUB_TOKEN });
      } catch (error) {
        const message = error instanceof Error ? error.message : "GitHub URL is not valid";
        return json({ error: message }, 400);
      }
      if (files.length === 0) {
        return json({ error: "No scannable skill, MCP, or source files found at that GitHub location" }, 404);
      }
      target = files.map((file) => file.path).join(", ");
    } else {
      const fetched = await fetchSafe(raw, fetchImpl, { maxBytes: MAX_URL_BYTES });
      if (isHtmlDocument(fetched.content, fetched.contentType)) {
        return json({ error: HTML_ERROR }, 400);
      }
      const filename = filenameFromUrl(fetched.url);
      files = [{ path: filename, content: fetched.content }];
      target = filename;
    }
  } else {
    return json({ error: "mode must be paste, github, url, or sample" }, 400);
  }

  const result = await scanFiles(files, { target });
  return json({
    result,
    files,
    markdown: toMarkdown(result),
    sarif: toSarif(result),
  });
}

export function isHtmlDocument(content: string, contentType: string): boolean {
  if (/text\/html/i.test(contentType)) return true;
  const start = content.trimStart().slice(0, 32).toLowerCase();
  return start.startsWith("<!doctype html") || start.startsWith("<html");
}

function filenameFromUrl(raw: string): string {
  try {
    const path = new URL(raw).pathname;
    const base = path.split("/").filter(Boolean).pop();
    return base || "remote.txt";
  } catch {
    return "remote.txt";
  }
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...corsHeaders() },
  });
}

function corsHeaders(): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type",
  };
}
