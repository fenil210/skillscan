import { classifyFile } from "./classify.js";
import { extractTools } from "./extract-tools.js";
import { isInstallDocPath, withFindingMeta } from "./finding-class.js";
import { verifyLockfile } from "./lockfile.js";
import { contextFor } from "./rules/helpers.js";
import { runRules } from "./rules/index.js";
import { countFindingClasses, countSeverities, gradeForScore, scoringKey, trustScore } from "./score.js";
import type { Finding, ScanOptions, ScanResult, SourceFile } from "./types.js";

export async function scanFiles(files: SourceFile[], options: ScanOptions = {}): Promise<ScanResult> {
  const findings: Finding[] = [];
  for (const file of files) {
    const kind = classifyFile(file.path, file.content);
    if (kind === "lockfile") continue;
    findings.push(...runRules(contextFor(file, kind)));
  }

  const tools = await extractTools(files);
  if (options.lockfile) {
    findings.push(...verifyLockfile(tools, options.lockfile));
  }

  const collapsed = collapseRepeatedFindings(dedupe(findings)).map(withFindingMeta).sort(compareFindings);
  const score = trustScore(collapsed);
  const classes = countFindingClasses(collapsed);
  return {
    target: options.target ?? files[0]?.path ?? ".",
    scannedAt: new Date().toISOString(),
    filesScanned: files.length,
    findings: collapsed,
    score,
    grade: gradeForScore(score, collapsed),
    counts: countSeverities(collapsed),
    threatCount: classes.threatCount,
    hygieneCount: classes.hygieneCount,
    tools,
  };
}

function dedupe(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  const out: Finding[] = [];
  for (const finding of findings) {
    const key = `${finding.ruleId}|${finding.file}|${finding.span.startLine}|${finding.span.startColumn}|${finding.title}|${finding.evidence ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(finding);
  }
  return out;
}

function collapseRepeatedFindings(findings: Finding[]): Finding[] {
  const groups = new Map<string, Finding[]>();
  const passthrough: Finding[] = [];
  for (const finding of findings) {
    if (!shouldCollapse(finding)) {
      passthrough.push(finding);
      continue;
    }
    const key = scoringKey(finding);
    const list = groups.get(key) ?? [];
    list.push(finding);
    groups.set(key, list);
  }

  const collapsed = [...passthrough];
  for (const list of groups.values()) {
    const primary = pickPrimary(list);
    if (list.length === 1) {
      collapsed.push(primary);
      continue;
    }
    collapsed.push({
      ...primary,
      message: `${primary.message} Seen ${list.length} times in this scan.`,
    });
  }
  return collapsed;
}

function shouldCollapse(finding: Finding): boolean {
  if (finding.ruleId === "unpinned-remote-package") return true;
  return finding.ruleId === "curl-pipe-shell" && isInstallDocPath(finding.file);
}

function pickPrimary(findings: Finding[]): Finding {
  return [...findings].sort((a, b) => {
    const rank = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
    return rank[a.severity] - rank[b.severity] || a.file.localeCompare(b.file) || a.span.startLine - b.span.startLine;
  })[0]!;
}

function compareFindings(a: Finding, b: Finding): number {
  const rank = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  return (
    rank[a.severity] - rank[b.severity] ||
    a.file.localeCompare(b.file) ||
    a.span.startLine - b.span.startLine ||
    a.span.startColumn - b.span.startColumn
  );
}
