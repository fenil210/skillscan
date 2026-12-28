import { canonicalizePublicUrl, githubRepoFromUrl } from "../shared/canonicalUrl";

export function githubOwnerRepo(raw: string): { owner: string; repo: string } | null {
  const canonical = canonicalizePublicUrl(raw);
  if (!canonical) return null;
  const pair = githubRepoFromUrl(canonical);
  if (!pair) return null;
  const [owner, repo] = pair.split("/");
  if (!owner || !repo) return null;
  return { owner, repo };
}
