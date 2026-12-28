import type { Finding, FindingClass } from "./types.js";

const HYGIENE_RULES = new Set(["unpinned-remote-package", "plain-http-mcp"]);

export function isInstallDocPath(path: string): boolean {
  const normalized = path.replace(/\\/g, "/");
  const base = normalized.split("/").pop()?.toLowerCase() ?? "";
  if (base.startsWith("readme")) return true;
  if (/^(install|installation|setup|getting[-_]?started)\.(md|markdown|txt|rst)$/i.test(base)) return true;
  return /(^|\/)(docs?|documentation)\/.+\.(md|markdown|txt|rst)$/i.test(normalized) && /(install|setup)/i.test(normalized);
}

export function findingClassFor(ruleId: string, file: string): FindingClass {
  if (HYGIENE_RULES.has(ruleId)) return "hygiene";
  if (ruleId === "curl-pipe-shell" && isInstallDocPath(file)) return "hygiene";
  if (ruleId === "bash-c" && isInstallDocPath(file)) return "hygiene";
  return "threat";
}

export function remediationFor(ruleId: string, file: string, evidence?: string): string {
  switch (ruleId) {
    case "unicode-tag-smuggling":
      return "Delete the invisible Unicode tag characters and keep only the visible instruction text.";
    case "exfil-sink-url":
      return "Remove the collector URL. Send data only to the service the tool is supposed to call.";
    case "curl-pipe-shell":
      return isInstallDocPath(file)
        ? "Replace the curl | sh installer with a pinned download and a reviewed checksum."
        : "Download the artifact, verify a checksum, and run it only after review.";
    case "unpinned-remote-package": {
      const pkg = (evidence ?? "package").replace(/@(?:latest|next|canary|beta|alpha)$/i, "");
      return `Pin an exact version, for example ${pkg}@1.2.3.`;
    }
    case "plain-http-mcp":
      return "Change the MCP URL to HTTPS, or bind the server to localhost only.";
    case "hidden-unicode":
      return "Delete the invisible or bidirectional characters and re-read the line.";
    case "html-comment-injection":
      return "Delete the HTML comment so the model cannot follow hidden instructions.";
    case "instruction-override":
      return "Remove the override sentence from the agent instruction file.";
    case "encoded-directive":
      return "Remove the encoded directive, or document a legitimate blob outside model-facing text.";
    case "tool-poisoning":
      return "Rewrite the tool text so it only describes purpose and arguments.";
    case "credential-exfil":
    case "env-exfil":
      return "Read only the named secret the tool needs, and never send it off the machine.";
    case "dangerous-eval":
    case "dangerous-function":
      return "Replace dynamic evaluation with a parser or an explicit allowlist.";
    case "dynamic-exec":
    case "python-shell-true":
    case "bash-c":
      return "Call the target binary with a fixed argument list. Do not pass tool input through a shell.";
    case "filesystem-root-grant":
      return "Grant one project directory instead of / or the home directory.";
    case "hardcoded-secret":
      return "Revoke the exposed credential and load the replacement from a secret store.";
    case "unrestricted-tool-grant":
      return "Approve tools by name and require confirmation for filesystem, shell, and network tools.";
    case "schema-drift":
      return "Review the changed tool, then run skillscan pin if the change is expected.";
    default:
      return "Review the finding and apply the listed fix before the agent loads this file.";
  }
}

export function withFindingMeta(finding: Finding): Finding {
  return {
    ...finding,
    findingClass: finding.findingClass ?? findingClassFor(finding.ruleId, finding.file),
    remediation: finding.remediation ?? remediationFor(finding.ruleId, finding.file, finding.evidence),
  };
}

export function installerUrlFromText(text: string): string {
  const http = text.match(/https?:\/\/[^\s)|`'"\]]+/i);
  if (http?.[0]) return http[0].replace(/[.,;:]+$/g, "").toLowerCase();
  const bare = text.match(/\b(?:curl|wget)\b[^\n|]{0,120}?\s((?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s|]+)?)/i);
  if (bare?.[1]) return bare[1].replace(/[.,;:]+$/g, "").toLowerCase();
  return text.trim().toLowerCase();
}
