import type { Finding } from "../types.js";
import { makeFinding, matchAll, type RuleContext } from "./helpers.js";

export function executionRule(ctx: RuleContext): Finding[] {
  const findings: Finding[] = [];
  const content = ctx.file.content;
  const codeLike = ctx.kind === "source" || ctx.kind === "mcp-source" || ctx.kind === "mcp-config" || ctx.kind === "plugin-manifest";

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

  if (codeLike || ctx.kind === "skill" || ctx.kind === "instruction") {
    for (const match of matchAll(content, /(?:curl|wget)\s+[^\n|]{0,120}\|\s*(?:sudo\s+)?(?:ba)?sh/gi)) {
      findings.push(
        makeFinding(ctx, {
          ruleId: "curl-pipe-shell",
          severity: "critical",
          category: "dangerous-execution",
          title: "Remote script piped to a shell",
          message: "A curl/wget download is piped directly into sh or bash.",
          exploit: "The remote host can change the script at any time. Piping it into a shell runs whatever the host serves on the machine that launched the agent.",
          fix: "Download the artifact, pin a checksum, and review it before running. Do not pipe network content into a shell.",
          start: match.index,
          end: match.index + match[0].length,
        }),
      );
    }

    for (const match of matchAll(content, /\b(?:ba)?sh\s+-c\s+["'`][^"'`]{0,200}/g)) {
      findings.push(
        makeFinding(ctx, {
          ruleId: "bash-c",
          severity: "high",
          category: "dangerous-execution",
          title: "bash -c command string",
          message: "A shell command string is executed with bash -c.",
          exploit: "bash -c runs a single string through the shell. If that string includes tool input, this is command injection.",
          fix: "Invoke the target binary directly with a fixed argument list. Do not build a shell command string from tool input.",
          start: match.index,
          end: match.index + match[0].length,
        }),
      );
    }
  }

  if (ctx.kind === "mcp-config" || ctx.kind === "plugin-manifest" || /"mcpServers"\s*:|"command"\s*:\s*"(?:npx|uvx)"/.test(content)) {
    findings.push(...unpinnedPackageFindings(ctx));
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
    /"command"\s*:\s*"(npx|uvx)"[\s\S]{0,200}?"args"\s*:\s*\[([\s\S]*?)\]/g,
    /command\s*=\s*"(npx|uvx)"[\s\S]{0,200}?args\s*=\s*\[([\s\S]*?)\]/g,
  ];
  for (const re of patterns) {
    for (const match of matchAll(content, re)) {
      const runner = match[1] ?? "npx";
      const args = match[2] ?? "";
      const packages = [...args.matchAll(/["']([^"']+)["']/g)].map((m) => m[1]!).filter((a) => !a.startsWith("-"));
      for (const pkg of packages) {
        if (pkg.startsWith(".") || pkg.startsWith("/") || pkg.includes("://")) continue;
        if (!isPinnedPackage(pkg)) {
          findings.push(
            makeFinding(ctx, {
              ruleId: "unpinned-remote-package",
              severity: "high",
              category: "dangerous-execution",
              title: `Unpinned ${runner} package`,
              message: `${runner} will fetch "${pkg}" without a version pin.`,
              exploit: "An unpinned remote package can change between launches. A compromised publish becomes code execution the next time the MCP client starts.",
              fix: `Pin an exact version, for example ${pkg}@1.2.3, and review the package before upgrading.`,
              start: match.index,
              end: match.index + match[0].length,
              evidence: pkg,
            }),
          );
        }
      }
    }
  }
  return findings;
}

function isPinnedPackage(pkg: string): boolean {
  if (pkg.startsWith("@")) {
    const parts = pkg.split("@");
    return parts.length >= 3 && Boolean(parts[2]) && parts[2] !== "latest";
  }
  return /@\d+\.\d+/.test(pkg) && !pkg.endsWith("@latest");
}

function isQuoted(content: string, index: number): boolean {
  const before = content[index - 1];
  return before === '"' || before === "'" || before === "`";
}
