import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/worker/index.js";
import { pngDimensions } from "../src/worker/png.js";

const INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>SkillScan: scan MCP servers and agent skills</title>
    <meta name="description" content="Scan MCP servers and agent skills for prompt injection, tool poisoning, and secret exfiltration." />
    <meta property="og:title" content="SkillScan: scan MCP servers and agent skills" />
    <meta property="og:description" content="Scan MCP servers and agent skills for prompt injection, tool poisoning, and secret exfiltration." />
    <meta property="og:image" content="https://skillscan.knocklane.dev/og/home.png" />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="SkillScan: scan MCP servers and agent skills" />
    <meta name="twitter:description" content="Scan MCP servers and agent skills for prompt injection, tool poisoning, and secret exfiltration." />
    <meta name="twitter:image" content="https://skillscan.knocklane.dev/og/home.png" />
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

function countMetaTags(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

const HOME_PNG = readFileSync(new URL("../public/og/home.png", import.meta.url));

function assetsEnv() {
  return {
    ASSETS: {
      fetch: async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
        if (url.pathname === "/og/home.png") {
          return new Response(HOME_PNG, {
            headers: {
              "content-type": "image/png",
              "cache-control": "public, max-age=31536000, immutable",
            },
          });
        }
        return new Response(INDEX_HTML, {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "public, max-age=0, must-revalidate",
          },
        });
      },
    },
  };
}

describe("readme badges", () => {
  it("returns an emerald A badge for an indexed repo", async () => {
    const res = await handleRequest(new Request("https://skillscan.test/badge/vercel-labs/skills.svg"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("public, max-age=3600");
    const svg = await res.text();
    expect(svg).toContain("#15803D");
    expect(svg).toContain("skillscan");
    expect(svg).toContain("A · 100/100");
  });

  it("returns an amber B badge and supports for-the-badge", async () => {
    const res = await handleRequest(
      new Request("https://skillscan.test/badge/browserbase/mcp-server-browserbase.svg?style=for-the-badge"),
    );
    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(svg).toContain("#B45309");
    expect(svg).toContain("B · 84/100");
    expect(svg).toContain('height="28"');
  });

  it("returns a grade B badge by report id", async () => {
    const res = await handleRequest(new Request("https://skillscan.test/badge/id/getsentry-sentry-mcp.svg"));
    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(svg).toContain("#B45309");
    expect(svg).toContain("B · 84/100");
  });

  it("returns a slate unindexed badge when the repo is missing", async () => {
    const res = await handleRequest(new Request("https://skillscan.test/badge/not-a-real-owner/not-a-real-repo.svg"));
    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(svg).toContain("#475569");
    expect(svg).toContain("unindexed");
  });
});

describe("open graph cards", () => {
  it("serves the home SVG card", async () => {
    const res = await handleRequest(new Request("https://skillscan.test/og/home.svg"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    const svg = await res.text();
    expect(svg).toContain('width="1200"');
    expect(svg).toContain('height="630"');
    expect(svg).toContain("#FFFFFF");
    expect(svg).toContain("skillscan.knocklane.dev · @fenillramoliya");
  });

  it("serves a report SVG card with grade, score, and findings", async () => {
    const res = await handleRequest(new Request("https://skillscan.test/og/r/getsentry-sentry-mcp.svg"));
    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(svg).toContain('width="8"');
    expect(svg).toContain("#B45309");
    expect(svg).toContain("tabular-nums");
    expect(svg).toContain("getsentry/sentry-mcp");
    expect(svg).toContain("84");
    expect(svg).toContain("skillscan.knocklane.dev · @fenillramoliya");
  });

  it("serves a pre-rendered 1200x630 home PNG for X summary cards", async () => {
    const dims = pngDimensions(new Uint8Array(HOME_PNG));
    expect(dims).toEqual({ width: 1200, height: 630 });

    const res = await handleRequest(new Request("https://skillscan.test/og/home.png"), assetsEnv());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(pngDimensions(bytes)).toEqual({ width: 1200, height: 630 });
  });

  it("falls back to the home PNG for per-report cards because resvg WASM is not bundled", async () => {
    // Workers free tier allows 10 ms CPU per request. Rasterizing 1200x630 SVG
    // with resvg WASM and fonts does not fit that budget, and the WASM plus font
    // payload is a poor match for a small Worker bundle. /og/r/:id.svg stays live,
    // while /og/r/:id.png and og:image use the static /og/home.png card.
    const res = await handleRequest(new Request("https://skillscan.test/og/r/anthropics-skills-pdf.png"), assetsEnv());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(pngDimensions(bytes)).toEqual({ width: 1200, height: 630 });
  });
});

describe("html open graph injection", () => {
  it("injects home PNG meta tags on GET /", async () => {
    const res = await handleRequest(new Request("https://skillscan.test/"), assetsEnv());
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<title>skillscan</title>");
    expect(html).toContain('property="og:image" content="https://skillscan.test/og/home.png"');
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
    expect(html).toContain('rel="canonical" href="https://skillscan.test/"');
    expect(countMetaTags(html, 'property="og:title"')).toBe(1);
    expect(countMetaTags(html, 'property="og:description"')).toBe(1);
    expect(countMetaTags(html, 'property="og:image"')).toBe(1);
    expect(countMetaTags(html, 'name="twitter:card"')).toBe(1);
  });

  it("injects report meta tags on GET /r/:id with a PNG og:image", async () => {
    const res = await handleRequest(new Request("https://skillscan.test/r/anthropics-skills-pdf"), assetsEnv());
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("pdf · Grade A · skillscan");
    expect(html).toContain('property="og:image" content="https://skillscan.test/og/r/anthropics-skills-pdf.png"');
    expect(html).toContain('name="twitter:image" content="https://skillscan.test/og/r/anthropics-skills-pdf.png"');
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
    expect(html).toContain('rel="canonical" href="https://skillscan.test/r/anthropics-skills-pdf"');
    expect(html).toMatch(/\.png"/);
    expect(countMetaTags(html, 'property="og:title"')).toBe(1);
    expect(countMetaTags(html, 'property="og:description"')).toBe(1);
    expect(countMetaTags(html, 'property="og:image"')).toBe(1);
    expect(countMetaTags(html, 'name="twitter:card"')).toBe(1);
  });
});
