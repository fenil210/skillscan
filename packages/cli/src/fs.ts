import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { shouldScanFile, type SourceFile } from "@skillscan/core";

const MAX_FILE_BYTES = 512_000;
const MAX_FILES = 400;

export function loadTarget(target: string): SourceFile[] {
  const abs = resolve(target);
  const st = statSync(abs);
  if (st.isFile()) {
    return [{ path: target, content: readLimited(abs) }];
  }
  const files: SourceFile[] = [];
  walk(abs, abs, files);
  return files;
}

export function loadPaths(paths: string[]): SourceFile[] {
  const files: SourceFile[] = [];
  for (const path of paths) {
    files.push(...loadTarget(path));
    if (files.length >= MAX_FILES) break;
  }
  return files.slice(0, MAX_FILES);
}

function walk(root: string, dir: string, out: SourceFile[]): void {
  if (out.length >= MAX_FILES) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (out.length >= MAX_FILES) return;
    const abs = join(dir, entry.name);
    const rel = relative(root, abs) || entry.name;
    if (entry.isDirectory()) {
      if (["node_modules", ".git", "dist", "build", "coverage", "vendor", ".wrangler"].includes(entry.name)) continue;
      walk(root, abs, out);
    } else if (shouldScanFile(rel) || shouldScanFile(entry.name)) {
      out.push({ path: rel, content: readLimited(abs) });
    }
  }
}

function readLimited(path: string): string {
  const buf = readFileSync(path);
  if (buf.byteLength > MAX_FILE_BYTES) {
    return buf.subarray(0, MAX_FILE_BYTES).toString("utf8");
  }
  return buf.toString("utf8");
}
