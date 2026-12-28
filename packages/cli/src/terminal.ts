import { revealHidden, type Finding, type ScanResult, type Severity } from "@skillscan/core";

const COLOR: Record<Severity | "reset" | "dim" | "bold", string> = {
  critical: "\x1b[31m",
  high: "\x1b[91m",
  medium: "\x1b[33m",
  low: "\x1b[36m",
  info: "\x1b[90m",
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
};

export function formatTerminal(result: ScanResult, options: { color?: boolean; quiet?: boolean } = {}): string {
  const color = options.color ?? false;
  const paint = (code: string | undefined, text: string) => (color && code ? `${code}${text}${COLOR.reset}` : text);
  const lines: string[] = [];

  if (!options.quiet) {
    lines.push(paint(COLOR.bold, "skillscan"));
    lines.push(`target   ${result.target}`);
    lines.push(`files    ${result.filesScanned}`);
    lines.push(`score    ${result.score}/100  grade ${result.grade}`);
    lines.push(
      `findings ${result.findings.length}  critical ${result.counts.critical}  high ${result.counts.high}  medium ${result.counts.medium}  low ${result.counts.low}  info ${result.counts.info}`,
    );
    lines.push(`threat   ${result.threatCount}  hygiene ${result.hygieneCount}`);
    lines.push("");
  }

  if (result.findings.length === 0) {
    lines.push("No findings.");
    return `${lines.join("\n")}\n`;
  }

  for (const finding of result.findings) {
    lines.push(formatFinding(finding, paint));
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

function formatFinding(finding: Finding, paint: (code: string | undefined, text: string) => string): string {
  const loc = `${finding.file}:${finding.span.startLine}:${finding.span.startColumn}`;
  const head = `${paint(COLOR[finding.severity], finding.severity.toUpperCase().padEnd(8))} ${paint(COLOR.bold, finding.title)}`;
  const body = [
    head,
    `  ${paint(COLOR.dim, loc)}  ${finding.ruleId}`,
    `  ${finding.message}`,
    `  exploit  ${finding.exploit}`,
    `  fix      ${finding.fix}`,
  ];
  if (finding.findingClass) body.push(`  class    ${finding.findingClass}`);
  if (finding.remediation) body.push(`  remedy   ${finding.remediation}`);
  const snippet = revealHidden(finding.snippet);
  for (const line of snippet.split("\n")) {
    body.push(`  ${paint(COLOR.dim, "│")} ${line}`);
  }
  if (finding.evidence) {
    body.push(`  evidence ${revealHidden(finding.evidence)}`);
  }
  return body.join("\n");
}
