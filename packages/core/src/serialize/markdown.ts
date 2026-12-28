import type { ScanResult } from "../types.js";

export function toMarkdown(result: ScanResult): string {
  const lines: string[] = [];
  lines.push(`# skillscan audit`);
  lines.push("");
  lines.push(`- Target: \`${result.target}\``);
  lines.push(`- Trust score: **${result.score}/100** (grade ${result.grade})`);
  lines.push(`- Files scanned: ${result.filesScanned}`);
  lines.push(
    `- Findings: ${result.findings.length} (critical ${result.counts.critical}, high ${result.counts.high}, medium ${result.counts.medium}, low ${result.counts.low}, info ${result.counts.info})`,
  );
  lines.push(`- Threat findings: ${result.threatCount}`);
  lines.push(`- Hygiene findings: ${result.hygieneCount}`);
  lines.push("");
  if (result.findings.length === 0) {
    lines.push("No findings.");
    lines.push("");
    return lines.join("\n");
  }
  lines.push("## Findings");
  lines.push("");
  for (const finding of result.findings) {
    lines.push(`### ${finding.severity.toUpperCase()} · ${finding.title}`);
    lines.push("");
    lines.push(`- Rule: \`${finding.ruleId}\``);
    lines.push(`- Location: \`${finding.file}:${finding.span.startLine}:${finding.span.startColumn}\``);
    lines.push(`- Category: ${finding.category}`);
    if (finding.findingClass) lines.push(`- Class: ${finding.findingClass}`);
    lines.push(`- ${finding.message}`);
    lines.push(`- Exploit: ${finding.exploit}`);
    lines.push(`- Fix: ${finding.fix}`);
    if (finding.remediation) lines.push(`- Remediation: ${finding.remediation}`);
    if (finding.evidence) lines.push(`- Evidence: \`${finding.evidence.replace(/`/g, "'")}\``);
    lines.push("");
    lines.push("```");
    lines.push(finding.snippet);
    lines.push("```");
    lines.push("");
  }
  return lines.join("\n");
}
