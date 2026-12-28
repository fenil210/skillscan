import { parseLockfile, scanFiles, toMarkdown, toSarif, type Lockfile, type SourceFile } from "@skillscan/core";
import { fetchGithubFiles, fetchGithubLockfile, githubScanTarget, isGithubInput, parseGithubInput, type GithubTarget } from "./github.js";
import { SAMPLES } from "./samples.js";
import { STAGE, type PinState } from "../shared/protocol.js";
import { fetchSafe, SsrfError } from "./ssrf.js";
import { loadPublicIndex, savePublicScan, wantsPublicIndexSave, type PublicIndexDb } from "./publicIndex.js";

export interface Env {
  ASSETS?: { fetch: typeof fetch };
  GITHUB_TOKEN?: string;
  DB?: PublicIndexDb;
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
    if (url.pathname === "/api/public-index" && request.method === "GET") {
      const payload = await loadPublicIndex(env.DB);
      return json(payload, 200, { "cache-control": "public, max-age=15" });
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

class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

interface PreparedScan {
  files: SourceFile[];
  target: string;
  lockText: string | null;
  sourceUrl: string | null;
}

async function handleScan(request: Request, env: Env, fetchImpl: typeof fetch): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "Request body must be JSON" }, 400);
  }

  const early = earlyError(body);
  if (early) return early;

  if (!wantsStream(request)) {
    try {
      const prepared = await collectScan(body, env, fetchImpl, () => {});
      return json(await finalizeScan(prepared, body, env));
    } catch (error) {
      return scanError(error);
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      try {
        const prepared = await collectScan(body, env, fetchImpl, (message) => send({ type: "stage", message }));
        send({ type: "result", ...(await finalizeScan(prepared, body, env)) });
      } catch (error) {
        send({ type: "error", error: error instanceof Error ? error.message : "Scan failed" });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      ...corsHeaders(),
    },
  });
}

function wantsStream(request: Request): boolean {
  return (request.headers.get("accept") ?? "").includes("application/x-ndjson");
}

function earlyError(body: Record<string, unknown>): Response | null {
  const mode = body.mode;
  if (mode === "paste") {
    const content = typeof body.content === "string" ? body.content : "";
    if (!content) return json({ error: "content is required" }, 400);
    if (content.length > MAX_PASTE_BYTES) return json({ error: "content exceeds size limit" }, 413);
    return null;
  }
  if (mode === "sample") {
    const id = typeof body.id === "string" ? body.id : "";
    if (!SAMPLES.some((item) => item.id === id)) return json({ error: "unknown sample" }, 404);
    return null;
  }
  if (mode === "github" || mode === "url") {
    const raw = typeof body.url === "string" ? body.url.trim() : "";
    if (!raw) return json({ error: "url is required" }, 400);
    return null;
  }
  return json({ error: "mode must be paste, github, url, or sample" }, 400);
}

async function collectScan(
  body: Record<string, unknown>,
  env: Env,
  fetchImpl: typeof fetch,
  onStage: (message: string) => void,
): Promise<PreparedScan> {
  const mode = body.mode;
  if (mode === "paste") {
    onStage(STAGE.paste);
    const filename = typeof body.filename === "string" && body.filename.trim() ? body.filename.trim() : "paste.txt";
    const content = typeof body.content === "string" ? body.content : "";
    return { files: [{ path: filename, content }], target: filename, lockText: null, sourceUrl: null };
  }

  if (mode === "sample") {
    onStage(STAGE.check);
    const id = typeof body.id === "string" ? body.id : "";
    const sample = SAMPLES.find((item) => item.id === id);
    if (!sample) throw new HttpError("unknown sample", 404);
    return { files: [{ path: sample.filename, content: sample.content }], target: sample.name, lockText: null, sourceUrl: null };
  }

  const raw = typeof body.url === "string" ? body.url.trim() : "";
  if (isGithubInput(raw)) {
    onStage(STAGE.fetchGithub);
    let parsed: GithubTarget;
    try {
      parsed = parseGithubInput(raw);
    } catch (error) {
      const message = error instanceof Error ? error.message : "GitHub URL is not valid";
      throw new HttpError(message, 400);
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
      throw new HttpError(message, 400);
    }
    if (files.length === 0) {
      throw new HttpError("No scannable skill, MCP, or source files found at that GitHub location", 404);
    }
    onStage(STAGE.check);
    return { files, target: githubScanTarget(parsed, files), lockText, sourceUrl: raw };
  }

  onStage(STAGE.fetchUrl);
  const fetched = await fetchSafe(raw, fetchImpl, { maxBytes: MAX_URL_BYTES });
  if (isHtmlDocument(fetched.content, fetched.contentType)) throw new HttpError(HTML_ERROR, 400);
  const filename = filenameFromUrl(fetched.url);
  onStage(STAGE.check);
  return { files: [{ path: filename, content: fetched.content }], target: filename, lockText: null, sourceUrl: raw };
}

async function finalizeScan(prepared: PreparedScan, body: Record<string, unknown>, env: Env) {
  const { lockfile, pin } = resolvePin(prepared.lockText);
  const result = await scanFiles(prepared.files, { target: prepared.target, lockfile });
  let savedToPublicIndex = false;
  if (wantsPublicIndexSave(body.saveToPublicIndex) && prepared.sourceUrl) {
    savedToPublicIndex = await savePublicScan(env.DB, prepared.sourceUrl, result, prepared.files);
  }
  return {
    result,
    files: prepared.files,
    markdown: toMarkdown(result),
    sarif: toSarif(result),
    pin,
    savedToPublicIndex,
  };
}

function resolvePin(lockText: string | null): { lockfile?: Lockfile; pin: PinState } {
  if (lockText === null) return { pin: "absent" };
  try {
    return { lockfile: parseLockfile(lockText), pin: "checked" };
  } catch {
    return { pin: "unreadable" };
  }
}

function scanError(error: unknown): Response {
  if (error instanceof HttpError) return json({ error: error.message }, error.status);
  if (error instanceof SsrfError) return json({ error: error.message }, 400);
  const message = error instanceof Error ? error.message : "Scan failed";
  return json({ error: message }, 500);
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

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...corsHeaders(), ...extraHeaders },
  });
}

function corsHeaders(): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type",
  };
}
