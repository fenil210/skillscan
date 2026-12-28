import {
  parseLockfile,
  scanFiles,
  toMarkdown,
  toSarif,
  type Lockfile,
  type ScanOptions,
  type SourceFile,
} from "@skillscan/core";
import type { PinState } from "../shared/protocol";
import type { ScanResponse } from "./api";

export const MAX_LOCAL_FILES = 40;
export const MAX_LOCAL_FILE_BYTES = 200_000;
export const MAX_LOCAL_TOTAL_BYTES = 1_500_000;

export async function scanLocalFiles(
  files: SourceFile[],
  target: string,
  options: { lockfile?: Lockfile; pin?: PinState } = {},
): Promise<ScanResponse> {
  if (files.length === 0) throw new Error("No scannable files found.");
  const total = files.reduce((sum, file) => sum + file.content.length, 0);
  if (total > MAX_LOCAL_TOTAL_BYTES) throw new Error("Those files are too large to scan in the browser.");

  const resolved = options.lockfile ? { lockfile: options.lockfile, pin: options.pin ?? "checked" } : resolveLockfile(files);
  const scanOptions: ScanOptions = { target };
  if (resolved.lockfile) scanOptions.lockfile = resolved.lockfile;
  const result = await scanFiles(files, scanOptions);
  return {
    result,
    files,
    markdown: toMarkdown(result),
    sarif: toSarif(result),
    pin: resolved.pin,
  };
}

export function resolveLockfile(files: SourceFile[]): { lockfile?: Lockfile; pin: PinState } {
  const lock = files.find((file) => file.path.replace(/\\/g, "/").split("/").pop()?.toLowerCase() === "skillscan.lock.json");
  if (!lock) return { pin: "absent" };
  try {
    return { lockfile: parseLockfile(lock.content), pin: "checked" };
  } catch {
    return { pin: "unreadable" };
  }
}

export function scannableLocalFiles(files: SourceFile[]): SourceFile[] {
  return files.filter((file) => {
    const path = file.path.replace(/\\/g, "/");
    if (/(^|\/)(node_modules|\.git|dist|build|coverage|vendor|__MACOSX)\//.test(path)) return false;
    const base = path.split("/").pop()?.toLowerCase() ?? "";
    if (!base || base.endsWith("/")) return false;
    if (base === "skillscan.lock.json") return true;
    return isAcceptedLocalName(base);
  });
}

export function isAcceptedLocalName(name: string): boolean {
  const base = name.replace(/\\/g, "/").split("/").pop()?.toLowerCase() ?? "";
  if (base === ".cursorrules" || base === "cursorrules" || base === "skill.md") return true;
  return /\.(?:md|mdc|markdown|json|toml|ts|tsx|js|jsx|mjs|cjs|py|sh)$/i.test(base);
}

export function isZipName(name: string): boolean {
  return name.toLowerCase().endsWith(".zip");
}
