export type Severity = "critical" | "high" | "medium" | "low" | "info";

export type FindingClass = "threat" | "hygiene";

export type Category =
  | "prompt-injection"
  | "tool-poisoning"
  | "exfiltration"
  | "dangerous-execution"
  | "permissions"
  | "schema-drift"
  | "hygiene";

export type FileKind =
  | "skill"
  | "instruction"
  | "mcp-config"
  | "plugin-manifest"
  | "mcp-source"
  | "tool-schema"
  | "source"
  | "lockfile"
  | "unknown";

export interface Span {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

export interface Finding {
  id: string;
  ruleId: string;
  severity: Severity;
  category: Category;
  title: string;
  message: string;
  exploit: string;
  fix: string;
  file: string;
  span: Span;
  snippet: string;
  evidence?: string;
  findingClass?: FindingClass;
  remediation?: string;
}

export interface SourceFile {
  path: string;
  content: string;
}

export interface ToolFingerprint {
  name: string;
  server?: string;
  description: string;
  inputSchema: unknown;
  hash: string;
  file: string;
  span: Span;
}

export interface Lockfile {
  version: 1;
  createdAt: string;
  tools: Array<{
    name: string;
    server?: string;
    hash: string;
    description: string;
    inputSchema: unknown;
  }>;
}

export interface SeverityCounts {
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
}

export type Grade = "A" | "B" | "C" | "D" | "F";

export interface ScanResult {
  target: string;
  scannedAt: string;
  filesScanned: number;
  findings: Finding[];
  score: number;
  grade: Grade;
  counts: SeverityCounts;
  threatCount: number;
  hygieneCount: number;
  tools: ToolFingerprint[];
}

export interface ScanOptions {
  target?: string;
  lockfile?: Lockfile;
}

export const SEVERITY_ORDER: Severity[] = ["critical", "high", "medium", "low", "info"];

export const SEVERITY_RANK: Record<Severity, number> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  info: 1,
};
