import type { PinState } from "../shared/protocol";

export interface CheckRow {
  id: string;
  title: string;
  status: "pass" | "flag" | "skip";
  count: number;
  note?: string;
}

const GROUPS: Array<{ id: string; title: string; ruleIds: string[]; categories: string[]; pin?: boolean }> = [
  {
    id: "hidden",
    title: "Hidden instructions & invisible text",
    ruleIds: ["hidden-unicode", "html-comment-injection", "instruction-override", "encoded-directive"],
    categories: ["prompt-injection"],
  },
  {
    id: "poison",
    title: "Tool poisoning & cross-tool hijacking",
    ruleIds: ["tool-poisoning"],
    categories: ["tool-poisoning"],
  },
  {
    id: "secrets",
    title: "Secret & credential access",
    ruleIds: ["credential-exfil", "env-exfil", "config-secret-exfil-surface", "hardcoded-secret"],
    categories: ["exfiltration"],
  },
  {
    id: "exec",
    title: "Dangerous commands & unpinned execution",
    ruleIds: [
      "dangerous-eval",
      "dangerous-function",
      "dynamic-exec",
      "python-shell-true",
      "curl-pipe-shell",
      "bash-c",
      "unpinned-remote-package",
    ],
    categories: ["dangerous-execution"],
  },
  {
    id: "perms",
    title: "Over-broad permissions",
    ruleIds: ["filesystem-root-grant", "plain-http-mcp", "unrestricted-tool-grant"],
    categories: ["permissions"],
  },
  {
    id: "supply",
    title: "Supply-chain integrity",
    ruleIds: ["schema-drift"],
    categories: ["schema-drift"],
    pin: true,
  },
];

export function summarizeChecks(findings: Array<{ ruleId: string; category: string }>, pin: PinState | undefined): CheckRow[] {
  const counts = new Map<string, number>();
  let other = 0;
  for (const finding of findings) {
    const group = groupFor(finding);
    if (!group) {
      other += 1;
      continue;
    }
    counts.set(group.id, (counts.get(group.id) ?? 0) + 1);
  }

  const rows: CheckRow[] = GROUPS.map((group) => {
    const count = counts.get(group.id) ?? 0;
    if (count > 0) return { id: group.id, title: group.title, status: "flag", count };
    if (group.pin) {
      if (pin === "checked") return { id: group.id, title: group.title, status: "pass", count: 0 };
      if (pin === "unreadable") {
        return { id: group.id, title: group.title, status: "skip", count: 0, note: "Pin file unreadable" };
      }
      return { id: group.id, title: group.title, status: "skip", count: 0, note: "No pin file" };
    }
    return { id: group.id, title: group.title, status: "pass", count: 0 };
  });

  if (other > 0) rows.push({ id: "other", title: "Other checks", status: "flag", count: other });
  return rows;
}

export function areaTitle(ruleId: string, category: string): string {
  return groupFor({ ruleId, category })?.title ?? "Security check";
}

export function displayTarget(target: string, files: Array<{ path: string }>): string {
  const paths = files.map((file) => file.path).filter(Boolean);
  const clean = target.trim();
  if (paths.length <= 1) {
    if (clean && !clean.includes(",")) return clean;
    return paths[0] || clean || "Scan";
  }
  if (clean && !clean.includes(",")) return clean;
  return commonFolder(paths) || paths[0] || "Scan";
}

export function filesScannedLabel(count: number): string {
  return count === 1 ? "1 file scanned" : `${count} files scanned`;
}

export function viewFilesLabel(count: number): string {
  return count === 1 ? "View 1 scanned file" : `View ${count} scanned files`;
}

export function spokenCheck(row: CheckRow): string {
  if (row.status === "pass") return "Clear";
  if (row.status === "flag") return row.count === 1 ? "1 found" : `${row.count} found`;
  return row.note ?? "Not checked";
}

function groupFor(finding: { ruleId: string; category: string }) {
  return (
    GROUPS.find((group) => group.ruleIds.includes(finding.ruleId)) ??
    GROUPS.find((group) => group.categories.includes(finding.category))
  );
}

function commonFolder(paths: string[]): string {
  const dirs = paths.map((path) => path.split("/").slice(0, -1));
  const first = dirs[0] ?? [];
  const shared: string[] = [];
  for (let index = 0; index < first.length; index += 1) {
    const part = first[index];
    if (!part || !dirs.every((dir) => dir[index] === part)) break;
    shared.push(part);
  }
  return shared.join("/");
}
