import { writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { scanFiles } from "../packages/core/src/index.ts";
import { fetchGithubFiles, fetchGithubLockfile, parseGithubInput } from "../apps/web/src/worker/github.ts";
import { findingsFromScan } from "../apps/web/src/shared/publicIndex.ts";
import { INDEX_ENTRIES, type IndexEntry } from "../apps/web/src/shared/benchmarkData.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TOKEN = process.env.GITHUB_TOKEN;
const CONCURRENCY = 6;

async function rescanEntry(entry: IndexEntry): Promise<IndexEntry> {
  const parsed = parseGithubInput(entry.githubUrl);
  const [files, lockText] = await Promise.all([
    fetchGithubFiles(parsed, fetch, { token: TOKEN }),
    fetchGithubLockfile(parsed, fetch, { token: TOKEN }),
  ]);
  const lockfile = lockText ? await parseLockfileSafe(lockText) : undefined;
  const result = await scanFiles(files, { target: entry.repo, lockfile });
  return {
    ...entry,
    score: Math.round(result.score),
    grade: result.grade,
    findings: findingsFromScan(result.findings),
  };
}

async function parseLockfileSafe(lockText: string) {
  try {
    const { parseLockfile } = await import("../packages/core/src/lockfile.ts");
    return parseLockfile(lockText);
  } catch {
    return undefined;
  }
}

async function mapPool<T, R>(items: T[], worker: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, () => run()));
  return results;
}

function engineLabel(): string {
  try {
    const hash = execSync("git rev-parse --short HEAD", { cwd: ROOT, encoding: "utf8" }).trim();
    return `skillscan main ${hash}`;
  } catch {
    return "skillscan main";
  }
}

function formatBenchmarkModule(entries: IndexEntry[], scannedOn: string, engine: string): string {
  const header = `export type IndexKind = "skill" | "mcp";
export type IndexGrade = "A" | "B" | "C" | "D" | "F";
export type IndexSeverity = "critical" | "high" | "medium" | "low" | "info";

export interface IndexFinding {
  ruleId: string;
  title: string;
  severity: IndexSeverity;
  category: string;
  file: string;
  line: number;
  column: number;
  excerpt: string;
  why: string;
  fix: string;
}

export interface IndexEntry {
  id: string;
  kind: IndexKind;
  name: string;
  repo: string;
  description: string;
  githubUrl: string;
  score: number;
  grade: IndexGrade;
  findings: IndexFinding[];
}

/** Scan date for the bundled public index (UTC). */
export const INDEX_SCANNED_ON = ${JSON.stringify(scannedOn)};

/** Engine used for the bundled scan. */
export const INDEX_ENGINE = ${JSON.stringify(engine)};

export const INDEX_ENTRIES: IndexEntry[] = `;
  return `${header}${JSON.stringify(entries, null, 2)};\n`;
}

async function main() {
  const scannedOn = new Date().toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const entries = await mapPool(INDEX_ENTRIES, rescanEntry);
  const outPath = fileURLToPath(new URL("../apps/web/src/shared/benchmarkData.ts", import.meta.url));
  writeFileSync(outPath, formatBenchmarkModule(entries, scannedOn, engineLabel()));
  const summary = summarize(entries);
  console.log(`Wrote ${entries.length} curated index rows to ${outPath}`);
  console.log(summary);
}

function summarize(entries: IndexEntry[]) {
  const clean = entries.filter((e) => e.findings.length === 0).length;
  const avg = entries.reduce((sum, e) => sum + e.score, 0) / entries.length;
  const blender = entries.find((e) => e.id === "ahujasid-blender-mcp");
  return {
    clean,
    flagged: entries.length - clean,
    averageScore: avg.toFixed(1),
    blender: blender ? { score: blender.score, grade: blender.grade, findings: blender.findings.length } : null,
  };
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});