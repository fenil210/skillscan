import type { ScanResult } from "@skillscan/core";
import { absoluteUrl } from "./site";

export function reportUrlForGithub(owner: string, repo: string): string {
  return absoluteUrl(`/r/github/${owner}/${repo}`);
}

export function reportUrlForId(id: string): string {
  return absoluteUrl(`/r/${encodeURIComponent(id)}`);
}

export function badgeSvgUrl(owner: string, repo: string): string {
  return absoluteUrl(`/badge/${owner}/${repo}.svg`);
}

export function badgeMarkdown(owner: string, repo: string): string {
  return `[![SkillScan](${badgeSvgUrl(owner, repo)})](${reportUrlForGithub(owner, repo)})`;
}

export function shareText(result: ScanResult, reportUrl: string, label?: string): string {
  const target = (label || result.target || "this target").trim();
  const findings = result.findings.length;
  const findingLabel = findings === 1 ? "1 finding" : `${findings} findings`;
  return `SkillScan graded ${target} ${result.score}/100 (Grade ${result.grade}) with ${findingLabel}. ${reportUrl}`;
}

export function shareIntentUrl(text: string): string {
  return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`;
}
