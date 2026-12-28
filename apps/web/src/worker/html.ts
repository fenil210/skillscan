import { reportSummary, type ScanReport } from "./reports.js";

export interface OgMeta {
  title: string;
  description: string;
  image: string;
  canonical: string;
}

export function homeOgMeta(origin: string): OgMeta {
  return {
    title: "skillscan",
    description: "Scan MCP servers and agent skills for prompt injection, tool poisoning, and secret exfiltration.",
    image: `${origin}/og/home.png`,
    canonical: `${origin}/`,
  };
}

export function sponsorOgMeta(origin: string): OgMeta {
  return {
    title: "Sponsor SkillScan",
    description: "Founding sponsorship, SkillScan Pro, and SkillScan Org. Scoring stays independent.",
    image: `${origin}/og/home.png`,
    canonical: `${origin}/sponsor`,
  };
}

export function reportOgMeta(origin: string, report: ScanReport): OgMeta {
  return {
    title: `${report.target} · Grade ${report.grade} · skillscan`,
    description: reportSummary(report),
    image: `${origin}/og/r/${encodeURIComponent(report.id)}.png`,
    canonical: `${origin}${report.permalink}`,
  };
}

export function mutableAssetResponse(asset: Response): Response {
  return new Response(asset.body, {
    status: asset.status,
    statusText: asset.statusText,
    headers: new Headers(asset.headers),
  });
}

export async function injectOgMeta(asset: Response, meta: OgMeta): Promise<Response> {
  const fresh = mutableAssetResponse(asset);
  const headers = new Headers(fresh.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.delete("content-length");
  headers.delete("etag");

  if (typeof HTMLRewriter === "function") {
    const rewritten = new HTMLRewriter()
      .on("title", {
        element(element) {
          element.setInnerContent(meta.title);
        },
      })
      .on('meta[property^="og:"]', {
        element(element) {
          element.remove();
        },
      })
      .on('meta[name^="twitter:"]', {
        element(element) {
          element.remove();
        },
      })
      .on('meta[name="description"]', {
        element(element) {
          element.remove();
        },
      })
      .on('link[rel="canonical"]', {
        element(element) {
          element.remove();
        },
      })
      .on("head", {
        element(element) {
          element.append(ogTags(meta), { html: true });
        },
      })
      .transform(fresh);
    return new Response(rewritten.body, { status: 200, headers });
  }

  const html = rewriteHtmlString(await fresh.text(), meta);
  return new Response(html, { status: 200, headers });
}

export async function loadIndexHtml(
  assets: { fetch: typeof fetch } | undefined,
  request: Request,
): Promise<Response> {
  if (!assets) {
    return new Response(FALLBACK_INDEX_HTML, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
  const origin = new URL(request.url).origin;
  const indexHtml = await assets.fetch(new Request(`${origin}/index.html`, { headers: request.headers }));
  if (indexHtml.ok) return indexHtml;
  return assets.fetch(new Request(`${origin}/`, { headers: request.headers }));
}

function ogTags(meta: OgMeta): string {
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  const image = escapeHtml(meta.image);
  const canonical = escapeHtml(meta.canonical);
  return [
    `<link rel="canonical" href="${canonical}">`,
    `<meta name="description" content="${description}">`,
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    `<meta property="og:image" content="${image}">`,
    `<meta property="og:type" content="website">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${title}">`,
    `<meta name="twitter:description" content="${description}">`,
    `<meta name="twitter:image" content="${image}">`,
  ].join("");
}

function rewriteHtmlString(html: string, meta: OgMeta): string {
  let next = html.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(meta.title)}</title>`);
  next = stripInjectedSocialMeta(next);
  if (/<\/head>/i.test(next)) {
    return next.replace(/<\/head>/i, `${ogTags(meta)}<meta name="description" content="${escapeHtml(meta.description)}" />\n</head>`);
  }
  return `${ogTags(meta)}<meta name="description" content="${escapeHtml(meta.description)}" />\n${next}`;
}

function stripInjectedSocialMeta(html: string): string {
  return html
    .replace(/<meta\s+property="og:[^"]*"[^>]*\/?>\s*/gi, "")
    .replace(/<meta\s+name="twitter:[^"]*"[^>]*\/?>\s*/gi, "")
    .replace(/<meta\s+name="description"[^>]*\/?>\s*/gi, "")
    .replace(/<link\s+rel="canonical"[^>]*\/?>\s*/gi, "");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const FALLBACK_INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>skillscan</title>
    <meta name="description" content="Scan MCP servers and agent skills for prompt injection, tool poisoning, and secret exfiltration." />
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;
