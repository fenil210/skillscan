import { shouldScanFile, type SourceFile } from "@skillscan/core";

const MAX_FILES = 30;
const MAX_FILE_BYTES = 200_000;
const MAX_TOTAL_BYTES = 1_500_000;
const CACHE_TTL_SECONDS = 300;
const USER_AGENT = "skillscan-web/0.1";

const TREE_COMPANIONS = [
  "SKILL.md",
  "mcp.json",
  ".mcp.json",
  "package.json",
  "README.md",
  "index.ts",
  "index.js",
  "server.ts",
  "server.py",
];

const ROOT_PROBES = ["SKILL.md", "mcp.json", ".mcp.json", "claude_desktop_config.json", "package.json", "README.md"];

const LINKED_EXT = /\.(?:md|sh|py|ts|js|json)$/i;

export type GithubKind = "repo" | "tree" | "blob" | "raw";

export interface GithubTarget {
  owner: string;
  repo: string;
  ref?: string;
  path?: string;
  kind: GithubKind;
}

export interface GithubFetchOptions {
  token?: string;
  cache?: Cache;
}

export function isGithubInput(raw: string): boolean {
  const value = raw.trim();
  if (!value) return false;
  if (/^https:\/\/(?:www\.)?github\.com\//i.test(value)) return true;
  if (/^https:\/\/raw\.githubusercontent\.com\//i.test(value)) return true;
  if (/^(?:www\.)?github\.com\//i.test(value)) return true;
  if (/^raw\.githubusercontent\.com\//i.test(value)) return true;
  if (!value.includes("://") && !value.includes(" ") && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[^\s]*)?$/.test(value)) {
    return true;
  }
  return false;
}

export function parseGithubUrl(raw: string): GithubTarget {
  return parseGithubInput(raw);
}

export function parseGithubInput(raw: string): GithubTarget {
  const value = raw.trim();
  if (!value) throw new Error("GitHub URL is required");

  if (!value.includes("://") && !/^(?:www\.)?github\.com\//i.test(value) && !/^raw\.githubusercontent\.com\//i.test(value)) {
    return parseShorthand(value);
  }

  const href = value.includes("://") ? value : `https://${value}`;
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    throw new Error("GitHub URL is not valid");
  }
  if (url.protocol !== "https:") throw new Error("Only https GitHub URLs are supported");

  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);

  if (host === "raw.githubusercontent.com") {
    if (parts.length < 4) throw new Error("raw.githubusercontent.com URL must include owner, repository, ref, and file path");
    return {
      owner: parts[0]!,
      repo: parts[1]!.replace(/\.git$/, ""),
      ref: parts[2],
      path: parts.slice(3).join("/"),
      kind: "raw",
    };
  }

  if (host !== "github.com") throw new Error("Only github.com and raw.githubusercontent.com URLs are supported");
  if (parts.length < 2) throw new Error("GitHub URL must include owner and repository");

  const owner = parts[0]!;
  const repo = parts[1]!.replace(/\.git$/, "");
  const action = parts[2];

  if (action === "blob" || action === "raw") {
    if (!parts[3] || parts.length < 5) throw new Error("GitHub file URL must include a ref and file path");
    return { owner, repo, ref: parts[3], path: parts.slice(4).join("/"), kind: "blob" };
  }
  if (action === "tree") {
    return { owner, repo, ref: parts[3], path: parts.slice(4).join("/") || undefined, kind: parts.length > 4 ? "tree" : "repo" };
  }
  if (parts.length === 2) return { owner, repo, kind: "repo" };
  throw new Error("Unsupported GitHub URL. Use a repository, /tree/ folder, /blob/ file, or raw file URL.");
}

function parseShorthand(value: string): GithubTarget {
  const parts = value.split("/").filter(Boolean);
  if (parts.length < 2) throw new Error("GitHub shorthand must be owner/repo or owner/repo/path");
  const owner = parts[0]!;
  const repo = parts[1]!.replace(/\.git$/, "");
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error("GitHub owner and repository names are invalid");
  }
  if (parts.length === 2) return { owner, repo, kind: "repo" };
  const path = parts.slice(2).join("/");
  assertSafePath(path);
  const kind: GithubKind = looksLikeFile(path) ? "blob" : "tree";
  return { owner, repo, path, kind };
}

export function githubScanTarget(target: GithubTarget, files: SourceFile[]): string {
  if (files.length <= 1) return files[0]?.path || `${target.owner}/${target.repo}`;
  if (target.path && !looksLikeFile(target.path)) return `${target.repo}/${target.path.replace(/\/+$/, "")}`;
  return `${target.owner}/${target.repo}`;
}

export function lockfilePathFor(target: GithubTarget): string {
  const folder = lockfileFolder(target);
  return folder ? `${folder}/skillscan.lock.json` : "skillscan.lock.json";
}

export async function fetchGithubLockfile(
  target: GithubTarget,
  fetchImpl: typeof fetch,
  options: GithubFetchOptions = {},
): Promise<string | null> {
  try {
    assertSafeTarget(target);
    const cache = options.cache ?? defaultCache();
    const ref = target.ref ?? (await resolveDefaultRef(target, fetchImpl, options.token, cache));
    const file = await fetchRawFile(target.owner, target.repo, ref, lockfilePathFor(target), fetchImpl);
    return file?.content ?? null;
  } catch {
    return null;
  }
}

function lockfileFolder(target: GithubTarget): string {
  if (!target.path) return "";
  if (target.kind === "blob" || target.kind === "raw" || looksLikeFile(target.path)) {
    const slash = target.path.lastIndexOf("/");
    return slash === -1 ? "" : target.path.slice(0, slash);
  }
  return target.path.replace(/\/+$/, "");
}

export async function fetchGithubFiles(
  target: GithubTarget,
  fetchImpl: typeof fetch,
  options: GithubFetchOptions = {},
): Promise<SourceFile[]> {
  assertSafeTarget(target);
  const cache = options.cache ?? defaultCache();

  if (target.kind === "blob" || target.kind === "raw") {
    const ref = target.ref ?? (await resolveDefaultRef(target, fetchImpl, options.token, cache));
    const file = await fetchRawFile(target.owner, target.repo, ref, target.path ?? "", fetchImpl);
    return file ? [file] : [];
  }

  if (target.kind === "tree") {
    return fetchTreeFiles(target, fetchImpl, options.token, cache);
  }

  return fetchRepoFiles(target, fetchImpl, options.token, cache);
}

async function fetchTreeFiles(
  target: GithubTarget,
  fetchImpl: typeof fetch,
  token: string | undefined,
  cache: Cache | undefined,
): Promise<SourceFile[]> {
  const refs = candidateRefs(target.ref);
  if (token) {
    for (const ref of refs) {
      const listed = await listViaApi(target.owner, target.repo, ref, target.path, fetchImpl, token, cache);
      if (listed.status === "ok") return fetchRawPaths(target.owner, target.repo, listed.ref, listed.paths, fetchImpl);
      if (listed.status === "rate-limit" || listed.status === "error") break;
    }
  }

  for (const ref of refs) {
    const files = await probeFolder(target.owner, target.repo, ref, target.path ?? "", fetchImpl);
    if (files.length > 0) return files;
  }
  return [];
}

async function fetchRepoFiles(
  target: GithubTarget,
  fetchImpl: typeof fetch,
  token: string | undefined,
  cache: Cache | undefined,
): Promise<SourceFile[]> {
  const api = await listViaApi(target.owner, target.repo, target.ref, undefined, fetchImpl, token, cache);
  if (api.status === "ok") {
    const ref = api.ref ?? target.ref ?? "main";
    return fetchRawPaths(target.owner, target.repo, ref, api.paths, fetchImpl);
  }

  for (const ref of candidateRefs(target.ref)) {
    const files = await probeRoot(target.owner, target.repo, ref, fetchImpl);
    if (files.length > 0) return files;
  }
  return [];
}

async function listViaApi(
  owner: string,
  repo: string,
  ref: string | undefined,
  prefix: string | undefined,
  fetchImpl: typeof fetch,
  token: string | undefined,
  cache: Cache | undefined,
): Promise<{ status: "ok"; paths: string[]; ref: string } | { status: "rate-limit" | "missing" | "error" }> {
  let resolvedRef = ref;
  if (!resolvedRef) {
    const repoRes = await githubApi(`https://api.github.com/repos/${owner}/${repo}`, fetchImpl, token, cache);
    if (isRateLimited(repoRes)) return { status: "rate-limit" };
    if (repoRes.status === 404) return { status: "missing" };
    if (!repoRes.ok) return { status: "error" };
    const body = (await repoRes.json()) as { default_branch?: string };
    resolvedRef = body.default_branch ?? "main";
  }

  const treeRes = await githubApi(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(resolvedRef)}?recursive=1`,
    fetchImpl,
    token,
    cache,
  );
  if (isRateLimited(treeRes)) return { status: "rate-limit" };
  if (treeRes.status === 404) return { status: "missing" };
  if (!treeRes.ok) return { status: "error" };

  const tree = (await treeRes.json()) as { tree?: Array<{ path?: string; type?: string; size?: number }> };
  const paths = (tree.tree ?? [])
    .filter((entry) => entry.type === "blob" && entry.path && shouldScanFile(entry.path))
    .filter((entry) => (entry.size ?? 0) <= MAX_FILE_BYTES)
    .map((entry) => entry.path!)
    .filter((path) => !prefix || path === prefix || path.startsWith(`${prefix}/`))
    .slice(0, MAX_FILES);
  return { status: "ok", paths, ref: resolvedRef };
}

async function probeFolder(
  owner: string,
  repo: string,
  ref: string,
  folder: string,
  fetchImpl: typeof fetch,
): Promise<SourceFile[]> {
  const prefix = folder.replace(/\/+$/, "");
  const files: SourceFile[] = [];
  const seen = new Set<string>();

  const skillPath = joinPath(prefix, "SKILL.md");
  const skill = await fetchRawFile(owner, repo, ref, skillPath, fetchImpl);
  if (skill) {
    files.push(skill);
    seen.add(skill.path);
  }

  for (const name of TREE_COMPANIONS) {
    if (name === "SKILL.md") continue;
    const path = joinPath(prefix, name);
    if (seen.has(path) || !shouldScanFile(path)) continue;
    const file = await fetchRawFile(owner, repo, ref, path, fetchImpl);
    if (!file) continue;
    files.push(file);
    seen.add(file.path);
  }

  if (skill) {
    for (const linked of referencedFiles(skill.content, prefix)) {
      if (seen.has(linked) || files.length >= MAX_FILES) continue;
      const file = await fetchRawFile(owner, repo, ref, linked, fetchImpl);
      if (!file) continue;
      files.push(file);
      seen.add(file.path);
    }
  }

  return capFiles(files);
}

async function probeRoot(owner: string, repo: string, ref: string, fetchImpl: typeof fetch): Promise<SourceFile[]> {
  const files: SourceFile[] = [];
  for (const name of ROOT_PROBES) {
    const file = await fetchRawFile(owner, repo, ref, name, fetchImpl);
    if (file) files.push(file);
  }
  const skill = files.find((file) => file.path === "SKILL.md" || file.path.endsWith("/SKILL.md"));
  if (skill) {
    for (const linked of referencedFiles(skill.content, "")) {
      if (files.some((file) => file.path === linked) || files.length >= MAX_FILES) continue;
      const file = await fetchRawFile(owner, repo, ref, linked, fetchImpl);
      if (file) files.push(file);
    }
  }
  return capFiles(files);
}

async function fetchRawPaths(
  owner: string,
  repo: string,
  ref: string,
  paths: string[],
  fetchImpl: typeof fetch,
): Promise<SourceFile[]> {
  const files: SourceFile[] = [];
  let total = 0;
  for (const path of paths) {
    const file = await fetchRawFile(owner, repo, ref, path, fetchImpl);
    if (!file) continue;
    total += file.content.length;
    if (total > MAX_TOTAL_BYTES) break;
    files.push(file);
  }
  return files;
}

async function fetchRawFile(
  owner: string,
  repo: string,
  ref: string,
  path: string,
  fetchImpl: typeof fetch,
): Promise<SourceFile | null> {
  if (!path) return null;
  assertSafePath(path);
  const url = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(ref)}/${path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
  const res = await fetchImpl(url, { headers: { "user-agent": USER_AGENT, accept: "text/plain, application/json, text/markdown, */*" } });
  if (!res.ok) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > MAX_FILE_BYTES) return null;
  const content = new TextDecoder().decode(buf);
  if (looksLikeHtml(content, res.headers.get("content-type") ?? "")) return null;
  return { path, content };
}

async function resolveDefaultRef(
  target: GithubTarget,
  fetchImpl: typeof fetch,
  token: string | undefined,
  cache: Cache | undefined,
): Promise<string> {
  const repoRes = await githubApi(`https://api.github.com/repos/${target.owner}/${target.repo}`, fetchImpl, token, cache);
  if (repoRes.ok) {
    const body = (await repoRes.json()) as { default_branch?: string };
    if (body.default_branch) return body.default_branch;
  }
  for (const ref of ["main", "master"]) {
    const probe = await fetchRawFile(target.owner, target.repo, ref, target.path ?? "README.md", fetchImpl);
    if (probe) return ref;
  }
  return "main";
}

async function githubApi(
  url: string,
  fetchImpl: typeof fetch,
  token: string | undefined,
  cache: Cache | undefined,
): Promise<Response> {
  const cacheKey = new Request(url, { method: "GET" });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": USER_AGENT,
  };
  if (token) headers.authorization = `Bearer ${token}`;

  const res = await fetchImpl(url, { headers });
  if (cache && res.ok) {
    const body = await res.arrayBuffer();
    const cached = new Response(body, {
      status: res.status,
      headers: {
        "content-type": res.headers.get("content-type") ?? "application/json",
        "cache-control": `max-age=${CACHE_TTL_SECONDS}`,
      },
    });
    await cache.put(cacheKey, cached.clone());
    return cached;
  }
  return res;
}

function referencedFiles(content: string, baseDir: string): string[] {
  const found = new Set<string>();
  const patterns = [/\[[^\]]*]\(([^)\s]+)\)/g, /`([^`\n]+\.(?:md|sh|py|ts|js|json))`/gi, /(?:^|\s)((?:\.{1,2}\/)?[\w./-]+\.(?:md|sh|py|ts|js|json))\b/gi];
  for (const re of patterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(content))) {
      const raw = (match[1] ?? "").split("#")[0]?.split("?")[0] ?? "";
      if (!raw || raw.includes("://") || raw.startsWith("#")) continue;
      if (!LINKED_EXT.test(raw)) continue;
      const resolved = resolveRelative(baseDir, raw);
      if (resolved) found.add(resolved);
    }
  }
  return [...found];
}

function resolveRelative(baseDir: string, rel: string): string | null {
  const start = rel.startsWith("/") ? rel.slice(1) : joinPath(baseDir, rel);
  const parts: string[] = [];
  for (const part of start.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return null;
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  const path = parts.join("/");
  if (!path || !shouldScanFile(path)) return null;
  return path;
}

function capFiles(files: SourceFile[]): SourceFile[] {
  const out: SourceFile[] = [];
  let total = 0;
  for (const file of files) {
    if (out.length >= MAX_FILES) break;
    total += file.content.length;
    if (total > MAX_TOTAL_BYTES) break;
    out.push(file);
  }
  return out;
}

function candidateRefs(ref: string | undefined): string[] {
  if (ref) return [ref];
  return ["main", "master"];
}

function looksLikeFile(path: string): boolean {
  const base = path.split("/").pop() ?? path;
  return /\.[A-Za-z0-9]+$/.test(base);
}

function joinPath(base: string, name: string): string {
  return base ? `${base.replace(/\/+$/, "")}/${name.replace(/^\/+/, "")}` : name.replace(/^\/+/, "");
}

function isRateLimited(res: Response): boolean {
  return res.status === 403 || res.status === 429;
}

function looksLikeHtml(content: string, contentType: string): boolean {
  if (/text\/html/i.test(contentType)) return true;
  const start = content.trimStart().slice(0, 32).toLowerCase();
  return start.startsWith("<!doctype html") || start.startsWith("<html");
}

function assertSafeTarget(target: GithubTarget): void {
  if (!/^[A-Za-z0-9_.-]+$/.test(target.owner) || !/^[A-Za-z0-9_.-]+$/.test(target.repo)) {
    throw new Error("GitHub owner and repository names are invalid");
  }
  if (target.path) assertSafePath(target.path);
  if (target.ref && (target.ref.includes("..") || target.ref.includes("\\"))) {
    throw new Error("GitHub ref is invalid");
  }
}

function assertSafePath(path: string): void {
  if (!path || path.includes("\\") || path.split("/").some((part) => part === ".." || part === "")) {
    throw new Error("GitHub path is invalid");
  }
}

function defaultCache(): Cache | undefined {
  try {
    return typeof caches !== "undefined" ? caches.default : undefined;
  } catch {
    return undefined;
  }
}
