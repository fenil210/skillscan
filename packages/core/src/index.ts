export type {
  Category,
  FileKind,
  Finding,
  FindingClass,
  Grade,
  Lockfile,
  ScanOptions,
  ScanResult,
  Severity,
  SeverityCounts,
  SourceFile,
  Span,
  ToolFingerprint,
} from "./types.js";
export { SEVERITY_ORDER, SEVERITY_RANK } from "./types.js";
export { scanFiles } from "./scan.js";
export { classifyFile, shouldScanFile } from "./classify.js";
export { extractTools } from "./extract-tools.js";
export { createLockfile, parseLockfile, verifyLockfile } from "./lockfile.js";
export { trustScore, gradeForScore, countSeverities, countFindingClasses } from "./score.js";
export { findingClassFor, isInstallDocPath, remediationFor } from "./finding-class.js";
export { findHiddenChars, revealHidden, stripHidden, findTagRuns, decodeTagText } from "./unicode.js";
export { sha256Hex, hashTool, canonicalJson } from "./hash.js";
export { toJson } from "./serialize/json.js";
export { toMarkdown } from "./serialize/markdown.js";
export { toSarif, toSarifString } from "./serialize/sarif.js";
export { RULE_CATALOG } from "./rules/index.js";
export { tomlMcpServers, parseTomlTables } from "./toml.js";
