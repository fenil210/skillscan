import { MAX_LOCAL_FILE_BYTES, MAX_LOCAL_FILES, MAX_LOCAL_TOTAL_BYTES, isAcceptedLocalName } from "./localScan";

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;

export async function extractZipTextFiles(buffer: ArrayBuffer): Promise<Array<{ path: string; content: string }>> {
  const bytes = new Uint8Array(buffer);
  const entries = readCentralDirectory(bytes);
  const files: Array<{ path: string; content: string }> = [];
  let total = 0;

  for (const entry of entries) {
    if (files.length >= MAX_LOCAL_FILES) break;
    if (entry.uncompressedSize > MAX_LOCAL_FILE_BYTES) continue;
    const path = normalizeZipPath(entry.name);
    if (!path || path.endsWith("/")) continue;
    const base = path.split("/").pop() ?? "";
    if (!isAcceptedLocalName(base) && base.toLowerCase() !== "skillscan.lock.json") continue;
    const raw = await inflateEntry(bytes, entry);
    if (raw.byteLength > MAX_LOCAL_FILE_BYTES) continue;
    if (looksBinary(raw)) continue;
    const content = new TextDecoder("utf-8", { fatal: false }).decode(raw);
    total += content.length;
    if (total > MAX_LOCAL_TOTAL_BYTES) throw new Error("That archive is too large to scan in the browser.");
    files.push({ path, content });
  }

  if (files.length === 0) throw new Error("No scannable skill, MCP, or source files found in that archive.");
  return files;
}

interface ZipEntry {
  name: string;
  method: number;
  flags: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

function readCentralDirectory(bytes: Uint8Array): ZipEntry[] {
  const eocd = findEocd(bytes);
  if (eocd < 0) throw new Error("That file is not a readable zip archive.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];

  for (let i = 0; i < count; i += 1) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== CENTRAL_SIG) {
      throw new Error("That zip archive is truncated.");
    }
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const nameBytes = bytes.subarray(offset + 46, offset + 46 + nameLen);
    const name = decodeZipName(nameBytes, flags);
    entries.push({ name, method, flags, compressedSize, uncompressedSize, localOffset });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function findEocd(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const min = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= min; i -= 1) {
    if (view.getUint32(i, true) === EOCD_SIG) return i;
  }
  return -1;
}

async function inflateEntry(bytes: Uint8Array, entry: ZipEntry): Promise<Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const offset = entry.localOffset;
  if (offset + 30 > bytes.length || view.getUint32(offset, true) !== LOCAL_SIG) {
    throw new Error("That zip archive is truncated.");
  }
  const nameLen = view.getUint16(offset + 26, true);
  const extraLen = view.getUint16(offset + 28, true);
  const dataStart = offset + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > bytes.length) throw new Error("That zip archive is truncated.");
  const payload = bytes.subarray(dataStart, dataEnd);
  if (entry.method === 0) return payload;
  if (entry.method === 8) return inflateRaw(payload);
  throw new Error("That zip archive uses an unsupported compression method.");
}

async function inflateRaw(payload: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser cannot extract zip archives.");
  }
  const copy = new Uint8Array(payload.byteLength);
  copy.set(payload);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function decodeZipName(bytes: Uint8Array, flags: number): string {
  const utf8 = (flags & 0x800) !== 0;
  return new TextDecoder(utf8 ? "utf-8" : "utf-8").decode(bytes);
}

function normalizeZipPath(name: string): string {
  return name.replace(/\\/g, "/").replace(/^\/+/, "");
}

function looksBinary(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 800);
  for (let i = 0; i < limit; i += 1) {
    if (bytes[i] === 0) return true;
  }
  return false;
}
