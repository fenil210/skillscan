import { RULE_CATALOG } from "../rules/index.js";
import type { ScanResult, Severity } from "../types.js";

const SARIF_LEVEL: Record<Severity, "error" | "warning" | "note"> = {
  critical: "error",
  high: "error",
  medium: "warning",
  low: "note",
  info: "note",
};

export function toSarif(result: ScanResult): object {
  const ruleIds = [...new Set([...RULE_CATALOG.map((r) => r.id), ...result.findings.map((f) => f.ruleId)])];
  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "skillscan",
            informationUri: "https://github.com/fenil210/skillscan",
            version: "0.1.0",
            rules: ruleIds.map((id) => {
              const meta = RULE_CATALOG.find((r) => r.id === id);
              return {
                id,
                name: meta?.title ?? id,
                shortDescription: { text: meta?.title ?? id },
                defaultConfiguration: { level: "warning" },
              };
            }),
          },
        },
        results: result.findings.map((finding) => ({
          ruleId: finding.ruleId,
          level: SARIF_LEVEL[finding.severity],
          message: { text: `${finding.title}: ${finding.message} Fix: ${finding.fix}` },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: finding.file },
                region: {
                  startLine: finding.span.startLine,
                  startColumn: finding.span.startColumn,
                  endLine: finding.span.endLine,
                  endColumn: finding.span.endColumn,
                  snippet: { text: finding.snippet },
                },
              },
            },
          ],
          properties: {
            severity: finding.severity,
            category: finding.category,
            findingClass: finding.findingClass,
            exploit: finding.exploit,
            remediation: finding.remediation,
            score: result.score,
            grade: result.grade,
            threatCount: result.threatCount,
            hygieneCount: result.hygieneCount,
          },
        })),
      },
    ],
  };
}

export function toSarifString(result: ScanResult): string {
  return `${JSON.stringify(toSarif(result), null, 2)}\n`;
}
