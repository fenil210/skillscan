import type { Finding, Lockfile, ToolFingerprint } from "./types.js";

export function createLockfile(tools: ToolFingerprint[], createdAt = new Date().toISOString()): Lockfile {
  return {
    version: 1,
    createdAt,
    tools: tools.map((tool) => ({
      name: tool.name,
      server: tool.server,
      hash: tool.hash,
      description: tool.description,
      inputSchema: tool.inputSchema,
    })),
  };
}

export function parseLockfile(content: string): Lockfile {
  const parsed = JSON.parse(content) as Lockfile;
  if (parsed.version !== 1 || !Array.isArray(parsed.tools)) {
    throw new Error("Invalid skillscan.lock.json: expected version 1 with a tools array");
  }
  return parsed;
}

export function verifyLockfile(tools: ToolFingerprint[], lockfile: Lockfile): Finding[] {
  const findings: Finding[] = [];
  const current = new Map(tools.map((tool) => [toolKey(tool.name, tool.server), tool]));
  const pinned = new Map(lockfile.tools.map((tool) => [toolKey(tool.name, tool.server), tool]));

  for (const [key, tool] of current) {
    const prior = pinned.get(key);
    if (!prior) {
      findings.push(driftFinding(tool, "New tool is not present in skillscan.lock.json", "A newly advertised tool can introduce unreviewed instructions after install."));
      continue;
    }
    if (prior.hash !== tool.hash) {
      findings.push({
        id: `schema-drift:${tool.file}:${tool.span.startLine}:${tool.name}`,
        ruleId: "schema-drift",
        severity: "high",
        category: "schema-drift",
        title: `Tool "${tool.name}" changed since pin`,
        message: `The name, description, or input schema for "${tool.name}" no longer matches skillscan.lock.json.`,
        exploit: "A compromised or updated MCP server can silently rewrite a tool description to inject instructions or redirect arguments after the user already trusted the server.",
        fix: "Review the new description and schema. If the change is expected, run skillscan pin again. If not, disable the server.",
        file: tool.file,
        span: tool.span,
        snippet: tool.description.slice(0, 240),
        evidence: `pinned ${prior.hash.slice(0, 12)} → current ${tool.hash.slice(0, 12)}`,
      });
    }
  }

  for (const [key, tool] of pinned) {
    if (!current.has(key)) {
      findings.push({
        id: `schema-drift-removed:${tool.name}`,
        ruleId: "schema-drift",
        severity: "medium",
        category: "schema-drift",
        title: `Pinned tool "${tool.name}" is missing`,
        message: `skillscan.lock.json includes "${tool.name}", but the current scan did not find it.`,
        exploit: "A server can drop a reviewed tool and replace it with a similarly named one, or hide a previously audited capability.",
        fix: "Confirm the server still exposes the expected tools, then re-pin if the removal is intentional.",
        file: "skillscan.lock.json",
        span: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 1 },
        snippet: tool.name,
      });
    }
  }

  return findings;
}

function toolKey(name: string, server?: string): string {
  return `${server ?? ""}::${name}`;
}

function driftFinding(tool: ToolFingerprint, message: string, exploit: string): Finding {
  return {
    id: `schema-drift-new:${tool.file}:${tool.name}`,
    ruleId: "schema-drift",
    severity: "medium",
    category: "schema-drift",
    title: `Unpinned tool "${tool.name}"`,
    message,
    exploit,
    fix: "Review the tool, then run skillscan pin to record the known-good snapshot.",
    file: tool.file,
    span: tool.span,
    snippet: tool.description.slice(0, 240),
  };
}
