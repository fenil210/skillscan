import { shouldScanFile, type SourceFile } from "@skillscan/core";

const MAX_FILES = 30;
const MAX_FILE_BYTES = 200_000;
const MAX_TOTAL_BYTES = 1_500_000;

export interface GithubTarget {
  owner: string;
  repo: string;
  ref?: string;
  path?: string;
}

export function parseGithubUrl(raw: string): GithubTarget {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("GitHub URL is not valid");
  }
  if (url.protocol !== "https:" || url.hostname !== "github.com") {
    throw new Error("Only https://github.com URLs are supported");
  }
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2) throw new Error("GitHub URL must include owner and repository");
  const owner = parts[0]!;
  const repo = parts[1]!.replace(/\.git$/, "");
  if (parts[2] === "blob" || parts[2] === "tree") {
    return { owner, repo, ref: parts[3], path: parts.slice(4).join("/") || undefined };
  }
  return { owner, repo };
}

export async function fetchGithubFiles(target: GithubTarget, fetchImpl: typeof fetch): Promise<SourceFile[]> {
  const headers = {
    accept: "application/vnd.github+json",
    "user-agent": "skillscan-web/0.1",
  };
  const repoRes = await fetchImpl(`https://api.github.com/repos/${target.owner}/${target.repo}`, { headers });
  if (repoRes.status === 403) throw new Error("GitHub API rate limit exceeded. Try paste mode or a raw file URL.");
  if (repoRes.status === 404) throw new Error("GitHub repository not found or not public");
  if (!repoRes.ok) throw new Error(`GitHub API error ${repoRes.status}`);
  const repo = (await repoRes.json()) as { default_branch?: string };
  const ref = target.ref ?? repo.default_branch ?? "main";

  if (target.path && !target.path.endsWith("/")) {
    const file = await fetchGithubFile(target.owner, target.repo, ref, target.path, fetchImpl, headers);
    return file ? [file] : [];
  }

  const treeRes = await fetchImpl(
    `https://api.github.com/repos/${target.owner}/${target.repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
    { headers },
  );
  if (treeRes.status === 403) throw new Error("GitHub API rate limit exceeded. Try paste mode or a raw file URL.");
  if (!treeRes.ok) throw new Error(`GitHub tree error ${treeRes.status}`);
  const tree = (await treeRes.json()) as { tree?: Array<{ path?: string; type?: string; size?: number }> };
  const paths = (tree.tree ?? [])
    .filter((entry) => entry.type === "blob" && entry.path && shouldScanFile(entry.path))
    .filter((entry) => (entry.size ?? 0) <= MAX_FILE_BYTES)
    .map((entry) => entry.path!)
    .filter((path) => !target.path || path === target.path || path.startsWith(`${target.path}/`))
    .slice(0, MAX_FILES);

  const files: SourceFile[] = [];
  let total = 0;
  for (const path of paths) {
    const file = await fetchGithubFile(target.owner, target.repo, ref, path, fetchImpl, headers);
    if (!file) continue;
    total += file.content.length;
    if (total > MAX_TOTAL_BYTES) break;
    files.push(file);
  }
  return files;
}

async function fetchGithubFile(
  owner: string,
  repo: string,
  ref: string,
  path: string,
  fetchImpl: typeof fetch,
  headers: Record<string, string>,
): Promise<SourceFile | null> {
  const res = await fetchImpl(
    `https://api.github.com/repos/${owner}/${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`,
    { headers },
  );
  if (!res.ok) return null;
  const body = (await res.json()) as { content?: string; encoding?: string; size?: number };
  if ((body.size ?? 0) > MAX_FILE_BYTES) return null;
  if (body.encoding === "base64" && body.content) {
    const binary = atob(body.content.replace(/\n/g, ""));
    if (binary.length > MAX_FILE_BYTES) return null;
    return { path, content: binary };
  }
  return null;
}
