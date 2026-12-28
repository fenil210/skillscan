import type { IndexEntry, IndexGrade } from "../shared/benchmarkData";

export type GradeBucket = "A" | "BC" | "DF";

export interface GradeDistribution {
  total: number;
  A: number;
  BC: number;
  DF: number;
  clean: number;
  flagged: number;
  averageScore: number;
}

export function gradeBucket(grade: IndexGrade): GradeBucket {
  if (grade === "A") return "A";
  if (grade === "B" || grade === "C") return "BC";
  return "DF";
}

export function gradeDistribution(entries: Array<Pick<IndexEntry, "grade" | "score" | "findings">>): GradeDistribution {
  const total = entries.length;
  let A = 0;
  let BC = 0;
  let DF = 0;
  let clean = 0;
  let scoreSum = 0;
  for (const entry of entries) {
    const bucket = gradeBucket(entry.grade);
    if (bucket === "A") A += 1;
    else if (bucket === "BC") BC += 1;
    else DF += 1;
    if (entry.findings.length === 0) clean += 1;
    scoreSum += entry.score;
  }
  return {
    total,
    A,
    BC,
    DF,
    clean,
    flagged: total - clean,
    averageScore: total === 0 ? 0 : scoreSum / total,
  };
}

export function bucketShare(count: number, total: number): number {
  if (total <= 0) return 0;
  return count / total;
}

export function bucketLabel(bucket: GradeBucket): string {
  if (bucket === "A") return "A";
  if (bucket === "BC") return "B-C";
  return "D-F";
}
