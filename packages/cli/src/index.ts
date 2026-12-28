#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createLockfile,
  parseLockfile,
  scanFiles,
  toJson,
  toMarkdown,
  toSarifString,
  type ScanResult,
  type Severity,
  SEVERITY_RANK,
} from "@skillscan/core";
import { discoverLocalTargets } from "./discover.js";
import { loadPaths, loadTarget } from "./fs.js";
import { formatTerminal } from "./terminal.js";

export interface CliIo {
  stdout: { write(chunk: string): void };
  stderr: { write(chunk: string): void };
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

interface ParsedArgs {
  command: "scan" | "pin" | "verify" | "help";
  target?: string;
  local: boolean;
  format: "terminal" | "json" | "sarif" | "markdown";
  failOn?: Severity;
  quiet: boolean;
}

export async function runCli(argv: string[], io: CliIo = defaultIo()): Promise<number> {
  try {
    const args = parseArgs(argv);
    if (args.command === "help") {
      io.stdout.write(helpText());
      return 0;
    }
    if (args.command === "scan") return await cmdScan(args, io);
    if (args.command === "pin") return await cmdPin(args, io);
    return await cmdVerify(args, io);
  } catch (error) {
    io.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}

async function cmdScan(args: ParsedArgs, io: CliIo): Promise<number> {
  const files = collectFiles(args, io);
  if (files.length === 0) {
    io.stderr.write("No MCP configs, skills, or source files found.\n");
    return 1;
  }
  const lockPath = resolve(io.cwd ?? process.cwd(), "skillscan.lock.json");
  const lockfile = existsSync(lockPath) ? parseLockfile(readFileSync(lockPath, "utf8")) : undefined;
  const result = await scanFiles(files, { target: args.target ?? (args.local || !args.target ? "local" : args.target), lockfile });
  writeResult(result, args, io);
  return exitFor(result, args.failOn);
}

async function cmdPin(args: ParsedArgs, io: CliIo): Promise<number> {
  const files = collectFiles(args, io);
  const result = await scanFiles(files, { target: args.target ?? "." });
  const lock = createLockfile(result.tools);
  const out = resolve(io.cwd ?? process.cwd(), "skillscan.lock.json");
  writeFileSync(out, `${JSON.stringify(lock, null, 2)}\n`);
  if (!args.quiet) io.stdout.write(`Pinned ${lock.tools.length} tool(s) to ${out}\n`);
  return 0;
}

async function cmdVerify(args: ParsedArgs, io: CliIo): Promise<number> {
  const lockPath = resolve(io.cwd ?? process.cwd(), "skillscan.lock.json");
  if (!existsSync(lockPath)) {
    io.stderr.write("skillscan.lock.json not found. Run skillscan pin first.\n");
    return 1;
  }
  const files = collectFiles(args, io);
  const lockfile = parseLockfile(readFileSync(lockPath, "utf8"));
  const result = await scanFiles(files, { target: args.target ?? ".", lockfile });
  const drift = result.findings.filter((f) => f.ruleId === "schema-drift");
  const classes = recountClasses(drift);
  writeResult({ ...result, findings: drift, counts: recount(drift), threatCount: classes.threatCount, hygieneCount: classes.hygieneCount }, args, io);
  return drift.length > 0 ? 1 : 0;
}

function collectFiles(args: ParsedArgs, io: CliIo) {
  if (args.local || !args.target) {
    const discovered = discoverLocalTargets({ cwd: io.cwd ?? process.cwd() });
    if (args.target && !args.local) return loadTarget(resolve(io.cwd ?? process.cwd(), args.target));
    if (discovered.length === 0 && args.target) return loadTarget(resolve(io.cwd ?? process.cwd(), args.target));
    if (discovered.length === 0) return [];
    return loadPaths(discovered);
  }
  return loadTarget(resolve(io.cwd ?? process.cwd(), args.target));
}

function writeResult(result: ScanResult, args: ParsedArgs, io: CliIo): void {
  if (args.format === "json") io.stdout.write(toJson(result));
  else if (args.format === "sarif") io.stdout.write(toSarifString(result));
  else if (args.format === "markdown") io.stdout.write(toMarkdown(result));
  else io.stdout.write(formatTerminal(result, { color: Boolean(io.env?.FORCE_COLOR) || process.stdout.isTTY, quiet: args.quiet }));
}

function exitFor(result: ScanResult, failOn?: Severity): number {
  if (!failOn) return result.findings.some((f) => f.severity === "critical" || f.severity === "high") ? 1 : 0;
  const threshold = SEVERITY_RANK[failOn];
  return result.findings.some((f) => SEVERITY_RANK[f.severity] >= threshold) ? 1 : 0;
}

function parseArgs(argv: string[]): ParsedArgs {
  const args = argv.slice(2);
  const parsed: ParsedArgs = { command: "scan", local: false, format: "terminal", quiet: false };
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i]!;
    if (token === "-h" || token === "--help") return { ...parsed, command: "help" };
    if (token === "--local") parsed.local = true;
    else if (token === "--quiet") parsed.quiet = true;
    else if (token === "--format") parsed.format = parseFormat(args[++i]);
    else if (token.startsWith("--format=")) parsed.format = parseFormat(token.slice(9));
    else if (token === "--fail-on") parsed.failOn = parseSeverity(args[++i]);
    else if (token.startsWith("--fail-on=")) parsed.failOn = parseSeverity(token.slice(10));
    else if (token === "scan" || token === "pin" || token === "verify") parsed.command = token;
    else if (token.startsWith("-")) throw new Error(`Unknown flag: ${token}`);
    else rest.push(token);
  }
  if (rest[0] && parsed.command === "scan" && !["scan", "pin", "verify"].includes(args[0] ?? "")) {
    parsed.target = rest[0];
  } else if (rest[0]) {
    parsed.target = rest[0];
  }
  if (args.length === 0) parsed.local = true;
  return parsed;
}

function parseFormat(value: string | undefined): ParsedArgs["format"] {
  if (value === "terminal" || value === "json" || value === "sarif" || value === "markdown") return value;
  throw new Error(`Invalid --format: ${value ?? ""}`);
}

function parseSeverity(value: string | undefined): Severity {
  if (value === "critical" || value === "high" || value === "medium" || value === "low" || value === "info") return value;
  throw new Error(`Invalid --fail-on: ${value ?? ""}`);
}

function helpText(): string {
  return `skillscan: security scanner for MCP servers and agent skills

Usage:
  skillscan scan [target] [--local] [--format terminal|json|sarif|markdown] [--fail-on critical|high|medium] [--quiet]
  skillscan pin [target]
  skillscan verify [target]

With no path, skillscan discovers local MCP configs and skills.
`;
}

function recount(findings: ScanResult["findings"]): ScanResult["counts"] {
  const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  return counts;
}

function recountClasses(findings: ScanResult["findings"]): { threatCount: number; hygieneCount: number } {
  let threatCount = 0;
  let hygieneCount = 0;
  for (const finding of findings) {
    if (finding.findingClass === "hygiene") hygieneCount += 1;
    else threatCount += 1;
  }
  return { threatCount, hygieneCount };
}

function defaultIo(): CliIo {
  return { stdout: process.stdout, stderr: process.stderr, cwd: process.cwd(), env: process.env };
}

const entry = process.argv[1] ?? "";
const isDirect =
  entry.endsWith("/packages/cli/dist/index.js") ||
  entry.endsWith("/packages/cli/src/index.ts") ||
  entry.endsWith("/skillscan") ||
  entry.endsWith("\\skillscan");
if (isDirect) {
  runCli(process.argv).then((code) => {
    process.exitCode = code;
  });
}
