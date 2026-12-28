import { classifyFile } from "./classify.js";
import { extractTools } from "./extract-tools.js";
import { verifyLockfile } from "./lockfile.js";
import { contextFor } from "./rules/helpers.js";
import { runRules } from "./rules/index.js";
import { countSeverities, gradeForScore, trustScore } from "./score.js";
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

  const deduped = dedupe(findings).sort(compareFindings);
  const score = trustScore(deduped);
  return {
    target: options.target ?? files[0]?.path ?? ".",
    scannedAt: new Date().toISOString(),
    filesScanned: files.length,
    findings: deduped,
    score,
    grade: gradeForScore(score, deduped),
    counts: countSeverities(deduped),
    tools,
  };
}

function dedupe(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  const out: Finding[] = [];
  for (const finding of findings) {
    const key = `${finding.ruleId}|${finding.file}|${finding.span.startLine}|${finding.span.startColumn}|${finding.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(finding);
  }
  return out;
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
