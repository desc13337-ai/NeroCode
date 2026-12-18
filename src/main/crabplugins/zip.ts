








import { readFile, writeFile } from "node:fs/promises";
import { isAbsolute, join, sep } from "node:path";
import { inflateRawSync } from "node:zlib";
import { describeError, ensureDir } from "./fsutil";

export const MAX_ZIP_BYTES = 256 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 20_000;
export const MAX_ENTRY_BYTES = 64 * 1024 * 1024;

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;

export interface ZipEntry {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
  method: number;
  localHeaderOffset: number;
  isDirectory: boolean;
}

export interface ZipArchive {
  entries: ZipEntry[];
  read: (entry: ZipEntry) => Buffer;
}

export function openZip(buffer: Buffer): ZipArchive {
  if (buffer.length > MAX_ZIP_BYTES) {
    throw new Error("Archive is larger than the 256 MB limit.");
  }

  let eocd = -1;
  const lowest = Math.max(0, buffer.length - 66_000);
  for (let index = buffer.length - 22; index >= lowest; index -= 1) {
    if (buffer.readUInt32LE(index) === EOCD_SIGNATURE) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a zip archive: no end-of-central-directory record.");

  const total = buffer.readUInt16LE(eocd + 10);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (centralOffset === 0xffffffff) throw new Error("Zip64 archives are not supported.");
  if (total > MAX_ZIP_ENTRIES) {
    throw new Error(`Archive has more than ${MAX_ZIP_ENTRIES} entries.`);
  }

  const entries: ZipEntry[] = [];
  let cursor = centralOffset;
  for (let index = 0; index < total; index += 1) {
    if (cursor + 46 > buffer.length) break;
    if (buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) break;
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    entries.push({
      name,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      isDirectory: name.endsWith("/"),
    });
    cursor += 46 + nameLength + extraLength + commentLength;
  }

  const read = (entry: ZipEntry): Buffer => {
    if (entry.uncompressedSize > MAX_ENTRY_BYTES) {
      throw new Error(`${entry.name} is larger than the 64 MB per-file limit.`);
    }
    const header = entry.localHeaderOffset;
    const nameLength = buffer.readUInt16LE(header + 26);
    const extraLength = buffer.readUInt16LE(header + 28);
    const start = header + 30 + nameLength + extraLength;
    const raw = buffer.subarray(start, start + entry.compressedSize);
    if (entry.method === 0) return Buffer.from(raw);
    if (entry.method === 8) return inflateRawSync(raw);
    throw new Error(`${entry.name} uses unsupported compression method ${entry.method}.`);
  };

  return { entries, read };
}

 
export function detectSingleRoot(entries: ZipEntry[]): string | null {
  const roots = new Set<string>();
  for (const entry of entries) {
    const first = entry.name.split("/")[0];
    if (first) roots.add(first);
  }
  return roots.size === 1 ? [...roots][0] : null;
}

export async function extractZipBuffer(
  buffer: Buffer,
  targetDir: string,
  options: { stripSingleRoot?: boolean } = {},
): Promise<{ ok: boolean; files: number; error?: string }> {
  let archive: ZipArchive;
  try {
    archive = openZip(buffer);
  } catch (error) {
    return { ok: false, files: 0, error: describeError(error) };
  }

  const strip = options.stripSingleRoot === false ? null : detectSingleRoot(archive.entries);
  await ensureDir(targetDir);
  let files = 0;

  for (const entry of archive.entries) {
    let name = entry.name;
    if (strip) {
      if (name === strip || name === `${strip}/`) continue;
      if (name.startsWith(`${strip}/`)) name = name.slice(strip.length + 1);
    }
    if (name === "") continue;
    if (name.includes("..") || isAbsolute(name) || name.includes("\0")) {
      return { ok: false, files, error: `Unsafe path in archive: ${entry.name}` };
    }
    const destination = join(targetDir, ...name.split("/"));
    if (!destination.startsWith(targetDir + sep) && destination !== targetDir) {
      return { ok: false, files, error: `Unsafe path in archive: ${entry.name}` };
    }
    if (entry.isDirectory) {
      await ensureDir(destination);
      continue;
    }
    try {
      await ensureDir(join(destination, ".."));
      await writeFile(destination, archive.read(entry));
      files += 1;
    } catch (error) {
      return { ok: false, files, error: describeError(error) };
    }
  }

  return { ok: true, files };
}

export async function extractZipFile(
  zipPath: string,
  targetDir: string,
  options: { stripSingleRoot?: boolean } = {},
): Promise<{ ok: boolean; files: number; error?: string }> {
  try {
    const buffer = await readFile(zipPath);
    return extractZipBuffer(buffer, targetDir, options);
  } catch (error) {
    return { ok: false, files: 0, error: describeError(error) };
  }
}
