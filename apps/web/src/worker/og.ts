import { gradeColor } from "./badges.js";
import { OG_HEIGHT, OG_WIDTH, renderFallbackOgPng } from "./png.js";
import { reportSummary, type ScanReport } from "./reports.js";

export const OG_FOOTER = "skillscan.knocklane.dev · @fenillramoliya";

export function renderHomeOgSvg(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}" role="img" aria-label="skillscan">
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="#FFFFFF"/>
  <rect width="8" height="${OG_HEIGHT}" fill="#111111"/>
  <text x="72" y="168" fill="#111111" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="28" font-weight="600" letter-spacing="2">SKILLSCAN</text>
  <text x="72" y="280" fill="#111111" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="64" font-weight="600">Scan MCP servers and agent skills</text>
  <text x="72" y="352" fill="#3F3F46" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="28">Prompt injection, tool poisoning, and secret exfiltration checks.</text>
  <text x="72" y="560" fill="#52525B" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="22">${escapeXml(OG_FOOTER)}</text>
</svg>`;
}

export function renderReportOgSvg(report: ScanReport): string {
  const color = gradeColor(report.grade);
  const counts = severityCounts(report);
  const target = clip(report.target, 42);
  const repo = clip(report.repo, 48);
  const summary = clip(reportSummary(report), 92);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}" role="img" aria-label="${escapeXml(`${report.target} grade ${report.grade}`)}">
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="#FFFFFF"/>
  <rect width="8" height="${OG_HEIGHT}" fill="${color}"/>
  <text x="72" y="88" fill="#52525B" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="22" font-weight="600" letter-spacing="2">SKILLSCAN REPORT</text>
  <text x="72" y="250" fill="${color}" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="168" font-weight="650">${escapeXml(report.grade)}</text>
  <text x="250" y="214" fill="#111111" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="72" font-weight="600" style="font-variant-numeric: tabular-nums">${report.score}<tspan fill="#71717A" font-size="36">/100</tspan></text>
  <text x="250" y="268" fill="#3F3F46" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="28">${escapeXml(summary)}</text>
  <text x="72" y="380" fill="#111111" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="40" font-weight="600">${escapeXml(target)}</text>
  <text x="72" y="428" fill="#3F3F46" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="26">${escapeXml(repo)}</text>
  <text x="72" y="500" fill="#111111" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="24" style="font-variant-numeric: tabular-nums">${escapeXml(counts)}</text>
  <text x="72" y="560" fill="#52525B" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="22">${escapeXml(OG_FOOTER)}</text>
</svg>`;
}

export function svgResponse(svg: string): Response {
  return new Response(svg, {
    status: 200,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}

export async function pngResponse(bytes: Uint8Array): Promise<Response> {
  return new Response(bytes, {
    status: 200,
    headers: {
      "content-type": "image/png",
      "cache-control": "public, max-age=3600",
    },
  });
}

export async function loadHomePng(assets: { fetch: typeof fetch } | undefined, requestUrl: string): Promise<Uint8Array> {
  if (assets) {
    try {
      const asset = await assets.fetch(new Request(new URL("/og/home.png", requestUrl)));
      if (asset.ok) {
        const bytes = new Uint8Array(await asset.arrayBuffer());
        if (bytes.length > 24) return bytes;
      }
    } catch {
      // Fall through to the generated card when the static asset is missing.
    }
  }
  return renderFallbackOgPng("#111111");
}

function severityCounts(report: ScanReport): string {
  const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const finding of report.findings) counts[finding.severity] += 1;
  if (report.findings.length === 0) return "No findings";
  return `Findings  critical ${counts.critical}  high ${counts.high}  medium ${counts.medium}  low ${counts.low}  info ${counts.info}`;
}

function clip(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, Math.max(0, max - 3))}...`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
