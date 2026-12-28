import { findingClassFor, installerUrlFromText, isInstallDocPath } from "./finding-class.js";
import type { Finding, FindingClass, Grade, Severity, SeverityCounts } from "./types.js";

const DEDUCTIONS: Record<Severity, number> = {
  critical: 25,
  high: 15,
  medium: 8,
  low: 3,
  info: 0,
};

export function countSeverities(findings: Finding[]): SeverityCounts {
  const counts: SeverityCounts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  return counts;
}

export function countFindingClasses(findings: Finding[]): { threatCount: number; hygieneCount: number } {
  let threatCount = 0;
  let hygieneCount = 0;
  for (const finding of findings) {
    const klass: FindingClass = finding.findingClass ?? findingClassFor(finding.ruleId, finding.file);
    if (klass === "hygiene") hygieneCount += 1;
    else threatCount += 1;
  }
  return { threatCount, hygieneCount };
}

export function trustScore(findings: Finding[]): number {
  let score = 100;
  for (const finding of findings) score -= DEDUCTIONS[finding.severity];
  return Math.max(0, Math.min(100, score));
}

export function gradeForScore(score: number, findings: Finding[]): Grade {
  if (findings.some((f) => f.severity === "critical")) {
    if (score >= 70) return "D";
    return "F";
  }
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}

export function scoringKey(finding: Finding): string {
  if (finding.ruleId === "unpinned-remote-package") {
    return `${finding.ruleId}|${normalizePackage(finding.evidence ?? finding.title)}`;
  }
  if (finding.ruleId === "curl-pipe-shell" && isInstallDocPath(finding.file)) {
    return `${finding.ruleId}|${finding.file}|${installerUrlFromText(finding.evidence ?? finding.snippet ?? finding.message)}`;
  }
  return `${finding.ruleId}|${finding.file}|${finding.span.startLine}|${finding.span.startColumn}|${finding.title}`;
}

function normalizePackage(value: string): string {
  return value.replace(/@(?:latest|next|canary|beta|alpha)$/i, "").toLowerCase();
}
