const TRACKING_PARAM = /^(?:utm_[a-z0-9_]+|fbclid|gclid|gclsrc|dclid|msclkid|mc_cid|mc_eid|igshid|si|ref_src|ref_url)$/i;

const GITHUB_SHORTHAND = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[^\s]*)?$/;

export function canonicalizePublicUrl(raw: string): string | null {
  const href = toHref(raw);
  if (!href) return null;

  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;

  url.hash = "";
  url.hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (url.hostname.startsWith("www.")) url.hostname = url.hostname.slice(4);

  const kept = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    if (TRACKING_PARAM.test(key)) continue;
    kept.append(key, value);
  }
  const search = kept.toString();
  url.search = search ? `?${search}` : "";

  const host = url.hostname;
  if (host === "github.com" || host === "raw.githubusercontent.com") {
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (parts.length >= 2) {
      parts[0] = parts[0]!.toLowerCase();
      parts[1] = parts[1]!.replace(/\.git$/i, "").toLowerCase();
      url.pathname = `/${parts.join("/")}`;
    }
  }

  const trimmedPath = url.pathname.replace(/\/+$/, "");
  url.pathname = trimmedPath || "/";

  let canonical = url.toString();
  if (canonical.endsWith("/") && (url.pathname === "/" || url.pathname === "")) {
    canonical = canonical.slice(0, -1);
  }
  return canonical;
}

export function githubRepoFromUrl(canonical: string): string | null {
  try {
    const url = new URL(canonical);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    if (host !== "github.com" && host !== "raw.githubusercontent.com") return null;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    return `${parts[0]!.toLowerCase()}/${parts[1]!.replace(/\.git$/i, "").toLowerCase()}`;
  } catch {
    return null;
  }
}

function toHref(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (/^(?:www\.)?github\.com\//i.test(value) || /^raw\.githubusercontent\.com\//i.test(value)) {
    return `https://${value}`;
  }
  if (!value.includes("://") && !value.includes(" ") && GITHUB_SHORTHAND.test(value)) {
    return `https://github.com/${value}`;
  }
  return null;
}
