import type { Finding } from "../types.js";
import { executionRule } from "./execution.js";
import { exfilRule } from "./exfil.js";
import { injectionRule } from "./injection.js";
import { permissionsRule } from "./permissions.js";
import { poisoningRule } from "./poisoning.js";
import { tagSmugglingRule } from "./tags.js";
import { unicodeRule } from "./unicode.js";
import type { RuleContext } from "./helpers.js";

export function runRules(ctx: RuleContext): Finding[] {
  return [
    ...unicodeRule(ctx),
    ...tagSmugglingRule(ctx),
    ...injectionRule(ctx),
    ...poisoningRule(ctx),
    ...exfilRule(ctx),
    ...executionRule(ctx),
    ...permissionsRule(ctx),
  ];
}

export const RULE_CATALOG = [
  { id: "hidden-unicode", category: "prompt-injection", title: "Hidden Unicode characters" },
  { id: "unicode-tag-smuggling", category: "prompt-injection", title: "Unicode tag-block smuggling" },
  { id: "html-comment-injection", category: "prompt-injection", title: "Instruction hidden in HTML comment" },
  { id: "instruction-override", category: "prompt-injection", title: "Instruction override" },
  { id: "encoded-directive", category: "prompt-injection", title: "Encoded prompt directive" },
  { id: "tool-poisoning", category: "tool-poisoning", title: "Tool poisoning / cross-tool shadowing" },
  { id: "credential-exfil", category: "exfiltration", title: "Credential exfiltration" },
  { id: "env-exfil", category: "exfiltration", title: "Environment exfiltration" },
  { id: "exfil-sink-url", category: "exfiltration", title: "Exfiltration sink URL" },
  { id: "dangerous-eval", category: "dangerous-execution", title: "Dynamic eval()" },
  { id: "dangerous-function", category: "dangerous-execution", title: "new Function()" },
  { id: "dynamic-exec", category: "dangerous-execution", title: "Dynamic process execution" },
  { id: "python-shell-true", category: "dangerous-execution", title: "subprocess shell=True" },
  { id: "curl-pipe-shell", category: "dangerous-execution", title: "curl | sh" },
  { id: "bash-c", category: "dangerous-execution", title: "Shell command string passed to bash -c" },
  { id: "unpinned-remote-package", category: "dangerous-execution", title: "Unpinned npx/uvx package" },
  { id: "filesystem-root-grant", category: "permissions", title: "Filesystem root grant" },
  { id: "plain-http-mcp", category: "permissions", title: "Plain HTTP MCP endpoint" },
  { id: "hardcoded-secret", category: "permissions", title: "Hardcoded secret" },
  { id: "schema-drift", category: "schema-drift", title: "Tool schema drift" },
] as const;
