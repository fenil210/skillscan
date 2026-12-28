import { extractZipTextFiles } from "./zip";
import {
  MAX_LOCAL_FILE_BYTES,
  MAX_LOCAL_FILES,
  isAcceptedLocalName,
  isZipName,
  scannableLocalFiles,
} from "./localScan";

export const LOCAL_FILE_ACCEPT =
  ".md,.mdc,.markdown,.json,.toml,.ts,.tsx,.js,.jsx,.mjs,.cjs,.py,.sh,.zip,.cursorrules,text/markdown,application/json,application/zip";

export async function readLocalScanFiles(fileList: ArrayLike<File>): Promise<{
  files: Array<{ path: string; content: string }>;
  label: string;
}> {
  const incoming = Array.from(fileList).slice(0, MAX_LOCAL_FILES);
  if (incoming.length === 0) throw new Error("Choose a file to scan.");

  if (incoming.length === 1 && isZipName(incoming[0]!.name)) {
    const archive = incoming[0]!;
    if (archive.size > MAX_LOCAL_FILE_BYTES * 8) throw new Error("That archive is too large to scan in the browser.");
    const files = scannableLocalFiles(await extractZipTextFiles(await archive.arrayBuffer()));
    return { files, label: archive.name };
  }

  const files: Array<{ path: string; content: string }> = [];
  for (const file of incoming) {
    if (isZipName(file.name)) {
      const extracted = await extractZipTextFiles(await file.arrayBuffer());
      files.push(...extracted);
      continue;
    }
    if (!isAcceptedLocalName(file.name) && file.name.toLowerCase() !== "skillscan.lock.json") {
      throw new Error("Drop a .md, .json, .toml, .ts, .js, .py, .sh, .cursorrules, or .zip file.");
    }
    if (file.size > MAX_LOCAL_FILE_BYTES) throw new Error("That file is too large to scan in the browser.");
    files.push({ path: file.name, content: await file.text() });
  }

  const scannable = scannableLocalFiles(files);
  if (scannable.length === 0) throw new Error("No scannable skill, MCP, or source files found.");
  const label = incoming.length === 1 ? incoming[0]!.name : `${scannable.length} local files`;
  return { files: scannable, label };
}
