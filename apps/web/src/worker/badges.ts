import type { ScanReport } from "./reports.js";

export type BadgeStyle = "flat" | "for-the-badge";

const LABEL = "skillscan";

export function parseBadgeStyle(raw: string | null): BadgeStyle {
  return raw === "for-the-badge" ? "for-the-badge" : "flat";
}

export function badgeMessage(report: ScanReport | null): { text: string; color: string } {
  if (!report) return { text: "unindexed", color: "#475569" };
  return { text: `${report.grade} · ${report.score}/100`, color: gradeColor(report.grade) };
}

export function gradeColor(grade: string): string {
  if (grade === "A") return "#15803D";
  if (grade === "B" || grade === "C") return "#B45309";
  return "#B91C1C";
}

export function renderBadgeSvg(report: ScanReport | null, style: BadgeStyle): string {
  const { text, color } = badgeMessage(report);
  return style === "for-the-badge" ? renderForTheBadge(text, color) : renderFlat(text, color);
}

export function badgeResponse(svg: string): Response {
  return new Response(svg, {
    status: 200,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}

function renderFlat(message: string, color: string): string {
  const labelWidth = textWidth(LABEL, 11) + 10;
  const messageWidth = textWidth(message, 11) + 10;
  const width = labelWidth + messageWidth;
  const labelX = labelWidth / 2;
  const messageX = labelWidth + messageWidth / 2;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="${escapeXml(`${LABEL}: ${message}`)}">
  <title>${escapeXml(`${LABEL}: ${message}`)}</title>
  <linearGradient id="s" x2="0" y2="100%">
    <stop offset="0" stop-color="#fff" stop-opacity=".7"/>
    <stop offset=".1" stop-color="#aaa" stop-opacity=".1"/>
    <stop offset=".9" stop-opacity=".3"/>
    <stop offset="1" stop-opacity=".5"/>
  </linearGradient>
  <clipPath id="r"><rect width="${width}" height="20" rx="3" fill="#fff"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${labelWidth}" height="20" fill="#555"/>
    <rect x="${labelWidth}" width="${messageWidth}" height="20" fill="${color}"/>
    <rect width="${width}" height="20" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
    <text x="${labelX}" y="15" fill="#010101" fill-opacity=".3">${LABEL}</text>
    <text x="${labelX}" y="14">${LABEL}</text>
    <text x="${messageX}" y="15" fill="#010101" fill-opacity=".3">${escapeXml(message)}</text>
    <text x="${messageX}" y="14">${escapeXml(message)}</text>
  </g>
</svg>`;
}

function renderForTheBadge(message: string, color: string): string {
  const label = LABEL.toUpperCase();
  const value = message.toUpperCase();
  const labelWidth = textWidth(label, 10) + 20;
  const messageWidth = textWidth(value, 10) + 20;
  const width = labelWidth + messageWidth;
  const labelX = labelWidth / 2;
  const messageX = labelWidth + messageWidth / 2;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="28" role="img" aria-label="${escapeXml(`${LABEL}: ${message}`)}">
  <title>${escapeXml(`${LABEL}: ${message}`)}</title>
  <g shape-rendering="crispEdges">
    <rect width="${labelWidth}" height="28" fill="#555"/>
    <rect x="${labelWidth}" width="${messageWidth}" height="28" fill="${color}"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="10" font-weight="700" letter-spacing="1">
    <text x="${labelX}" y="18">${escapeXml(label)}</text>
    <text x="${messageX}" y="18">${escapeXml(value)}</text>
  </g>
</svg>`;
}

function textWidth(value: string, size: number): number {
  let width = 0;
  for (const char of value) {
    if (char === " ") width += size * 0.33;
    else if (char === "·" || char === "." || char === "/") width += size * 0.4;
    else if (char >= "0" && char <= "9") width += size * 0.62;
    else if (char === char.toUpperCase() && char !== char.toLowerCase()) width += size * 0.72;
    else width += size * 0.58;
  }
  return Math.ceil(width);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
