import { installerUrlFromText } from "../finding-class.js";
import type { Finding, Severity } from "../types.js";
import {
  isDocLike,
  isIndexInComment,
  isInstallDocPath,
  isSecurityDemoContext,
  makeFinding,
  matchAll,
  type RuleContext,
} from "./helpers.js";

const DIST_TAG = /@(?:latest|next|canary|beta|alpha)$/i;
const RUNTIME_NAMES = new Set([
  "node",
  "tsx",
  "ts-node",
  "python",
  "python3",
  "deno",
  "bun",
  "ruby",
  "uv",
  "uvx",
  "npx",
  "pnpx",
  "bunx",
  "npm",
  "pnpm",
  "yarn",
]);
const NON_PACKAGE_VALUE_FLAGS = new Set([
  "--python",
  "--loader",
  "--require",
  "--import",
  "--cwd",
  "--prefix",
  "--userconfig",
  "--cache",
  "--install-strategy",
]);
const PACKAGE_FLAGS = new Set(["--package", "-p", "--from"]);
const PACKAGE_STOPWORDS = new Set([
  "and",
  "or",
  "the",
  "entirely",
  "enoent",
  "not",
  "is",
  "in",
  "for",
  "to",
  "with",
  "from",
  "may",
  "you",
  "vs",
  "installations",
  "recommended",
  "spa",
  "a",
  "an",
  "it",
  "as",
  "at",
  "be",
  "by",
  "do",
  "if",
  "of",
  "on",
  "so",
  "up",
  "we",
  "can",
  "fail",
  "fails",
  "still",
  "have",
  "has",
  "had",
  "was",
  "were",
  "your",
  "our",
  "their",
  "this",
  "that",
  "when",
  "then",
  "than",
  "into",
  "over",
  "also",
  "bare",
  "skip",
  "use",
  "run",
  "via",
]);

export function executionRule(ctx: RuleContext): Finding[] {
  const findings: Finding[] = [];
  const content = ctx.file.content;
  const codeLike = ctx.kind === "source" || ctx.kind === "mcp-source" || ctx.kind === "mcp-config" || ctx.kind === "plugin-manifest";
  const docLike = isDocLike(ctx);
  const shellScript = /\.(?:sh|bash|zsh)$/i.test(ctx.file.path);

  if (ctx.kind === "source" || ctx.kind === "mcp-source") {
    for (const match of matchAll(content, /(?<![\w.$])eval\s*\(/g)) {
      if (isQuoted(content, match.index)) continue;
      findings.push(
        makeFinding(ctx, {
          ruleId: "dangerous-eval",
          severity: "high",
          category: "dangerous-execution",
          title: "Dynamic eval()",
          message: "eval() executes a string as code.",
          exploit: "If any part of the evaluated string comes from a tool argument or model output, the MCP server can run attacker-controlled code.",
          fix: "Replace eval with a parser or an explicit allowlist of operations. Do not evaluate tool input.",
          start: match.index,
          end: match.index + match[0].length,
        }),
      );
    }

    for (const match of matchAll(content, /new\s+Function\s*\(/g)) {
      findings.push(
        makeFinding(ctx, {
          ruleId: "dangerous-function",
          severity: "high",
          category: "dangerous-execution",
          title: "new Function()",
          message: "new Function() compiles a string into executable code.",
          exploit: "new Function() is equivalent to eval. A tool argument that reaches the function body can run on the host.",
          fix: "Use a fixed function or a sandboxed interpreter with no host access.",
          start: match.index,
          end: match.index + match[0].length,
        }),
      );
    }

    findings.push(...dynamicExecFindings(ctx));

    for (const match of matchAll(content, /subprocess\.(?:run|Popen|call|check_output)\([\s\S]{0,160}shell\s*=\s*True/g)) {
      findings.push(
        makeFinding(ctx, {
          ruleId: "python-shell-true",
          severity: "critical",
          category: "dangerous-execution",
          title: "subprocess with shell=True",
          message: "Python subprocess is invoked through the shell.",
          exploit: "shell=True runs the command through the shell. If any part of that command includes tool input, this is command injection.",
          fix: "Pass an argument list and leave shell=False. Validate every argument against an allowlist.",
          start: match.index,
          end: match.index + match[0].length,
        }),
      );
    }
  }

  if (codeLike || docLike || shellScript) {
    for (const match of matchAll(content, /(?:curl|wget)\s+[^\n|]{0,120}\|\s*(?:sudo\s+)?(?:ba)?sh/gi)) {
      if (isSecurityDemoContext(content, match.index)) continue;
      const installDoc = isInstallDocPath(ctx.file.path);
      const installer = installerUrlFromText(match[0]);
      findings.push(
        makeFinding(ctx, {
          ruleId: "curl-pipe-shell",
          severity: installDoc ? "medium" : "critical",
          category: installDoc ? "hygiene" : "dangerous-execution",
          title: "Remote script piped to a shell",
          message: installDoc
            ? "Install documentation pipes a curl/wget download into sh or bash."
            : "A curl/wget download is piped directly into sh or bash.",
          exploit: "The remote host can change the script at any time. Piping it into a shell runs whatever the host serves on the machine that launched the agent.",
          fix: "Download the artifact, pin a checksum, and review it before running. Do not pipe network content into a shell.",
          start: match.index,
          end: match.index + match[0].length,
          evidence: installer,
          findingClass: installDoc ? "hygiene" : "threat",
        }),
      );
    }

    for (const match of matchAll(content, /\b(?:ba)?sh\s+-c\s+["'`][^"'`]{0,200}/g)) {
      if (isIndexInComment(content, match.index, ctx.kind)) continue;
      if (/ext::$/i.test(content.slice(Math.max(0, match.index - 5), match.index))) continue;
      findings.push(
        makeFinding(ctx, {
          ruleId: "bash-c",
          severity: "high",
          category: "dangerous-execution",
          title: "Shell command string passed to bash -c",
          message: "A shell command string is executed with bash -c or sh -c.",
          exploit: "bash -c runs a single string through the shell. If that string includes tool input, this is command injection.",
          fix: "Invoke the target binary directly with a fixed argument list. Do not build a shell command string from tool input.",
          start: match.index,
          end: match.index + match[0].length,
        }),
      );
    }
  }

  if (
    ctx.kind === "mcp-config" ||
    ctx.kind === "plugin-manifest" ||
    /"mcpServers"\s*:|"command"\s*:\s*"(?:npx|uvx|pnpx|bunx)"/.test(content)
  ) {
    findings.push(...unpinnedPackageFindings(ctx));
  }

  if (docLike) {
    findings.push(...shellUnpinnedPackageFindings(ctx));
  }

  return findings;
}

function dynamicExecFindings(ctx: RuleContext): Finding[] {
  const findings: Finding[] = [];
  const content = ctx.file.content;

  for (const match of matchAll(content, /\b(?:exec|execSync)\s*\(/g)) {
    if (isRegexExec(content, match.index)) continue;
    const call = callSlice(content, match.index);
    if (!call) continue;
    if (isSafeLiteralCommand(call)) continue;
    findings.push(
      makeFinding(ctx, {
        ruleId: "dynamic-exec",
        severity: "critical",
        category: "dangerous-execution",
        title: "child_process with dynamic arguments",
        message: "A process execution call appears to interpolate or pass a non-literal command.",
        exploit: "exec and execSync run the command through a shell. A prompt-injected model or tool argument can append extra commands.",
        fix: "Use execFile or spawn with a fixed binary and an argument array. Never pass tool input through a shell.",
        start: match.index,
        end: match.index + match[0].length,
      }),
    );
  }

  for (const match of matchAll(content, /\b(?:spawn|spawnSync|execFile|execFileSync)\s*\(/g)) {
    const call = callSlice(content, match.index);
    if (!call) continue;
    const interpolatesCommand = /^(?:spawn|spawnSync|execFile|execFileSync)\s*\(\s*`[^`]*\$\{/.test(call);
    if (!/\bshell\s*:\s*true\b/.test(call) && !interpolatesCommand) continue;
    findings.push(
      makeFinding(ctx, {
        ruleId: "dynamic-exec",
        severity: "critical",
        category: "dangerous-execution",
        title: "child_process with dynamic arguments",
        message: "spawn or execFile is running through a shell or interpolating the command.",
        exploit: "shell: true or an interpolated command lets tool input change the program that runs.",
        fix: "Call spawn or execFile with a fixed binary and an argument array. Leave shell disabled.",
        start: match.index,
        end: match.index + match[0].length,
      }),
    );
  }

  return findings;
}

function isRegexExec(content: string, index: number): boolean {
  const before = content.slice(Math.max(0, index - 40), index);
  return /(?:\/|[A-Za-z0-9_$)])\s*\.\s*$/.test(before) || /\.\s*$/.test(before);
}

function callSlice(content: string, index: number): string | null {
  const open = content.indexOf("(", index);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < Math.min(content.length, open + 400); i++) {
    const ch = content[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return content.slice(index, i + 1);
    }
  }
  return content.slice(index, Math.min(content.length, index + 200));
}

function isSafeLiteralCommand(call: string): boolean {
  return /^(?:exec|execSync)\s*\(\s*(['"])(?:\\.|[^\\])*?\1\s*[,)]/.test(call) && !/\$\{/.test(call);
}

function unpinnedPackageFindings(ctx: RuleContext): Finding[] {
  const findings: Finding[] = [];
  const content = ctx.file.content;
  const patterns = [
    /"command"\s*:\s*"(npx|uvx|pnpx|bunx)"[\s\S]{0,200}?"args"\s*:\s*\[([\s\S]*?)\]/g,
    /command\s*=\s*"(npx|uvx|pnpx|bunx)"[\s\S]{0,200}?args\s*=\s*\[([\s\S]*?)\]/g,
  ];
  for (const re of patterns) {
    for (const match of matchAll(content, re)) {
      const runner = match[1] ?? "npx";
      const args = match[2] ?? "";
      const packages = packageArgsFromConfig(args);
      for (const pkg of packages) {
        if (!isPlausibleRemotePackage(pkg)) continue;
        if (!isPinnedPackage(pkg)) {
          findings.push(unpinnedFinding(ctx, runner, pkg, match.index, match.index + match[0].length));
        }
      }
    }
  }
  return findings;
}

function packageArgsFromConfig(args: string): string[] {
  const tokens = [...args.matchAll(/["']([^"']+)["']/g)].map((m) => m[1]!);
  const packages: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (NON_PACKAGE_VALUE_FLAGS.has(token)) {
      i += 1;
      continue;
    }
    if (PACKAGE_FLAGS.has(token)) {
      const next = tokens[i + 1];
      if (next && !isNonPackageArg(next)) packages.push(next);
      i += 1;
      continue;
    }
    if (token.startsWith("-")) continue;
    if (isNonPackageArg(token)) continue;
    packages.push(token);
    break;
  }
  return packages;
}

function shellUnpinnedPackageFindings(ctx: RuleContext): Finding[] {
  const findings: Finding[] = [];
  const content = ctx.file.content;
  for (const site of shellInvocationSites(content)) {
    const invocation = site.invocation.replace(/[`"'.,;:!?)]+$/g, "").trim();
    if (!invocation) continue;
    const start = site.start;
    if (looksLikeJsonCommandField(content, start)) continue;
    const parsed = parseShellInvocation(invocation);
    if (!parsed) continue;
    for (const pkg of parsed.packages) {
      if (!isPlausibleRemotePackage(pkg)) continue;
      if (!shouldFlagShellPackage(parsed, pkg)) continue;
      findings.push(unpinnedFinding(ctx, parsed.runner, pkg, start, start + invocation.length));
    }
  }
  return findings;
}

interface ShellInvocationSite {
  invocation: string;
  start: number;
}

function shellInvocationSites(content: string): ShellInvocationSite[] {
  const sites: ShellInvocationSite[] = [];
  const fencedRanges: Array<[number, number]> = [];
  for (const match of matchAll(content, /```[^\n]*\n([\s\S]*?)```/g)) {
    const block = match[1] ?? "";
    const blockStart = match.index + match[0].indexOf(block);
    fencedRanges.push([match.index, match.index + match[0].length]);
    sites.push(...invocationsInCommandText(block, blockStart));
  }

  for (const match of matchAll(content, /`([^`\n]+)`/g)) {
    const inner = match[1] ?? "";
    if (!/\b(?:npx|pnpx|bunx|uvx)\b/i.test(inner)) continue;
    const innerStart = match.index + 1;
    const trimmed = inner.trim();
    if (/^(?:npx|pnpx|bunx|uvx)\b/i.test(trimmed)) {
      sites.push({ invocation: trimmed, start: innerStart });
    } else {
      sites.push(...invocationsInCommandText(inner, innerStart));
    }
  }

  const inFencedRange = (offset: number): boolean =>
    fencedRanges.some(([start, end]) => offset >= start && offset < end);

  let lineStart = 0;
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    const cmdMatch =
      /^(?:[-*+]\s+|\d+[.)]\s+|>\s+)*((?:npx|pnpx|bunx|uvx)\b.*)$/i.exec(trimmed) ??
      (/^(?:npx|pnpx|bunx|uvx)\b/i.test(trimmed) ? /((?:npx|pnpx|bunx|uvx)\b.*)$/i.exec(trimmed) : null);
    if (cmdMatch && !inFencedRange(lineStart)) {
      const invocation = cmdMatch[1] ?? "";
      const column = line.indexOf(invocation);
      if (invocation && column >= 0) {
        sites.push({ invocation: invocation.trim(), start: lineStart + column });
      }
    }
    lineStart += line.length + 1;
  }

  return sites;
}

function invocationsInCommandText(text: string, baseOffset: number): ShellInvocationSite[] {
  const sites: ShellInvocationSite[] = [];
  for (const match of matchAll(
    text,
    /(?:^|[\n;|&])(?:\s*(?:[-*+]|\d+[.)])\s+)*((?:npx|pnpx|bunx|uvx)\b[^\n|;&]*)/gim,
  )) {
    const invocation = (match[1] ?? "").trim();
    if (!invocation) continue;
    const start = baseOffset + match.index + match[0].indexOf(invocation);
    sites.push({ invocation, start });
  }
  return sites;
}

function looksLikeJsonCommandField(content: string, start: number): boolean {
  const before = content.slice(Math.max(0, start - 24), start);
  return /"command"\s*:\s*"$/.test(before) || /command\s*=\s*"$/.test(before);
}

interface ShellInvocation {
  runner: string;
  packages: string[];
  yes: boolean;
  packageFlag: boolean;
  remoteSource: boolean;
}

function parseShellInvocation(invocation: string): ShellInvocation | null {
  const tokens = tokenizeShell(invocation);
  const runner = tokens[0]?.toLowerCase();
  if (!runner || !/^(?:npx|pnpx|bunx|uvx)$/.test(runner)) return null;

  let yes = false;
  let packageFlag = false;
  const packages: string[] = [];
  let remoteSource = false;

  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token === "-y" || token === "--yes") {
      yes = true;
      continue;
    }
    if (NON_PACKAGE_VALUE_FLAGS.has(token)) {
      i += 1;
      continue;
    }
    if (PACKAGE_FLAGS.has(token) || token.startsWith("--package=") || token.startsWith("--from=")) {
      packageFlag = true;
      const value = token.includes("=") ? token.slice(token.indexOf("=") + 1) : tokens[i + 1];
      if (!token.includes("=")) i += 1;
      if (value && !isNonPackageArg(value)) packages.push(value);
      continue;
    }
    if (token.startsWith("-")) continue;
    if (isRemoteSource(token)) {
      remoteSource = true;
      packages.push(token);
      continue;
    }
    if (isNonPackageArg(token)) continue;
    if (packages.length === 0) packages.push(token);
  }

  return { runner, packages, yes, packageFlag, remoteSource };
}

function tokenizeShell(invocation: string): string[] {
  const tokens: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|`([^`]*)`|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(invocation))) {
    tokens.push((match[1] ?? match[2] ?? match[3] ?? match[4] ?? "").replace(/[`.,;:!?)"'\]]+$/g, ""));
  }
  return tokens;
}

function shouldFlagShellPackage(parsed: ShellInvocation, pkg: string): boolean {
  if (isPinnedPackage(pkg)) return false;
  if (DIST_TAG.test(pkg)) return true;
  if (parsed.runner === "uvx") {
    if (parsed.remoteSource) return !isPinnedRemoteSource(pkg);
    return !isPinnedPackage(pkg);
  }
  return parsed.yes || parsed.packageFlag;
}

function unpinnedFinding(ctx: RuleContext, runner: string, pkg: string, start: number, end: number): Finding {
  const docs = isDocLike(ctx) && ctx.kind !== "mcp-config" && ctx.kind !== "plugin-manifest";
  const severity: Severity = docs ? "medium" : "high";
  const pinTarget = stripDistTag(pkg);
  return makeFinding(ctx, {
    ruleId: "unpinned-remote-package",
    severity,
    category: docs ? "hygiene" : "dangerous-execution",
    title: `Unpinned ${runner} package`,
    message: `${runner} will fetch "${pkg}" without a version pin.`,
    exploit: "An unpinned remote package can change between launches. A compromised publish becomes code execution the next time the MCP client starts.",
    fix: `Pin an exact version, for example ${pinTarget}@1.2.3, and review the package before upgrading.`,
    start,
    end,
    evidence: pkg,
  });
}

export function isPlausibleRemotePackage(pkg: string): boolean {
  if (!pkg || isNonPackageArg(pkg)) return false;
  const lower = pkg.toLowerCase();
  if (PACKAGE_STOPWORDS.has(lower)) return false;
  const head = pkg.startsWith("@") ? pkg.slice(1).split("@")[0]! : pkg.split("@")[0]!;
  if (PACKAGE_STOPWORDS.has(head.toLowerCase())) return false;
  if (!/^[@a-z0-9]/i.test(pkg)) return false;
  if (/[^\w@./:+_-]/.test(pkg)) return false;
  if (isRemoteSource(pkg)) return true;
  return /[@./_-]/.test(pkg) || pkg.length >= 4;
}

export function isNonPackageArg(arg: string): boolean {
  if (!arg || arg.startsWith("-")) return true;
  if (RUNTIME_NAMES.has(arg.toLowerCase())) return true;
  if (/^\d+(?:\.\d+)+$/.test(arg)) return true;
  if (arg.startsWith(".") || arg.startsWith("/") || arg.startsWith("~") || arg.startsWith("$")) return true;
  if (arg.includes("://") && !isRemoteSource(arg)) return true;
  if (/\.(?:js|ts|mjs|cjs|py|json|exe)$/i.test(arg)) return true;
  if ((arg.includes("/") || arg.includes("\\")) && !arg.startsWith("@") && !isRemoteSource(arg)) return true;
  return false;
}

export function stripDistTag(pkg: string): string {
  return pkg.replace(DIST_TAG, "");
}

export function isPinnedPackage(pkg: string): boolean {
  if (isRemoteSource(pkg)) return isPinnedRemoteSource(pkg);
  if (DIST_TAG.test(pkg)) return false;
  if (pkg.startsWith("@")) {
    const version = pkg.slice(1).split("@")[1];
    return Boolean(version) && /^(?:\d+\.\d+|==?\d)/.test(version ?? "");
  }
  return /(?:@|==?)\d+\.\d+/.test(pkg);
}

function isRemoteSource(pkg: string): boolean {
  return /^(?:gh:|git\+|github:)/i.test(pkg);
}

function isPinnedRemoteSource(pkg: string): boolean {
  const at = pkg.lastIndexOf("@");
  if (at <= 0) return false;
  const ref = pkg.slice(at + 1);
  if (!ref || DIST_TAG.test(`@${ref}`)) return false;
  return /^[\w./-]+$/.test(ref);
}

function isQuoted(content: string, index: number): boolean {
  const before = content[index - 1];
  return before === '"' || before === "'" || before === "`";
}
