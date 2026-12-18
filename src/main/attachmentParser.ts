import type { IpcMain } from "electron";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { extname } from "node:path";
import { gunzipSync, inflateRawSync, inflateSync } from "node:zlib";
import { handleIpc } from "./ipcHelper";

export interface AttachmentAnalysisRequest {
  name: string;
  mimeType?: string;
  dataUrl?: string;
  path?: string;
}

export interface AttachmentAnalysis {
  ok: boolean;
  kind: string;
  summary: string;
  content: string;
  metadata: Record<string, string | number | boolean>;
  warnings: string[];
  error?: string;
}

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
  flags: number;
}

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_EXTRACTED_CHARS = 100_000;
const MAX_ARCHIVE_ENTRIES = 500;
const MAX_ARCHIVE_OUTPUT_BYTES = 32 * 1024 * 1024;
const cache = new Map<string, AttachmentAnalysis>();

function bounded(value: string, max = MAX_EXTRACTED_CHARS): string {
  return value.length <= max
    ? value
    : `${value.slice(0, max)}\n\n[Extracted content truncated: ${value.length - max} characters omitted]`;
}

function decodeDataUrl(dataUrl: string): Buffer {
  const match = /^data:([^;,]*)(;base64)?,([\s\S]*)$/i.exec(dataUrl);
  if (!match) throw new Error("Attachment data is not a valid data URL.");
  const payload = match[3] ?? "";
  const estimated = match[2]
    ? Math.floor((payload.length * 3) / 4)
    : payload.length;
  if (estimated > MAX_ATTACHMENT_BYTES)
    throw new Error("Attachment exceeds the 20 MB analysis limit.");
  const data = match[2]
    ? Buffer.from(payload, "base64")
    : Buffer.from(decodeURIComponent(payload), "utf8");
  if (data.byteLength > MAX_ATTACHMENT_BYTES)
    throw new Error("Attachment exceeds the 20 MB analysis limit.");
  return data;
}

async function loadAttachment(
  request: AttachmentAnalysisRequest,
): Promise<Buffer> {
  if (request.dataUrl) return decodeDataUrl(request.dataUrl);
  if (!request.path) throw new Error("Attachment has no readable data.");
  const stat = await fs.stat(request.path);
  if (!stat.isFile()) throw new Error("Attachment path is not a file.");
  if (stat.size > MAX_ATTACHMENT_BYTES)
    throw new Error("Attachment exceeds the 20 MB analysis limit.");
  return fs.readFile(request.path);
}

function extension(name: string): string {
  return extname(name).slice(1).toLowerCase();
}

function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function entropy(data: Buffer): number {
  if (!data.length) return 0;
  const counts = new Uint32Array(256);
  for (const value of data) counts[value] += 1;
  let result = 0;
  for (const count of counts) {
    if (!count) continue;
    const probability = count / data.length;
    result -= probability * Math.log2(probability);
  }
  return Number(result.toFixed(3));
}

function decodeText(data: Buffer): string {
  if (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe)
    return data.subarray(2).toString("utf16le");
  if (data.length >= 2 && data[0] === 0xfe && data[1] === 0xff) {
    const swapped = Buffer.alloc(Math.max(0, data.length - 2));
    for (let i = 2; i + 1 < data.length; i += 2) {
      swapped[i - 2] = data[i + 1];
      swapped[i - 1] = data[i];
    }
    return swapped.toString("utf16le");
  }
  return data.toString("utf8").replace(/^\uFEFF/, "");
}

function looksTextual(data: Buffer): boolean {
  if (!data.length) return true;
  const sample = data.subarray(0, Math.min(data.length, 32_768));
  let controls = 0;
  let zeros = 0;
  for (const value of sample) {
    if (value === 0) zeros += 1;
    else if (value < 9 || (value > 13 && value < 32)) controls += 1;
  }
  let evenZeros = 0;
  let oddZeros = 0;
  let evenPrintable = 0;
  let oddPrintable = 0;
  for (let index = 0; index < sample.length; index += 1) {
    const value = sample[index];
    if (index % 2 === 0) {
      if (value === 0) evenZeros += 1;
      else if (value >= 9 && (value <= 13 || value >= 32)) evenPrintable += 1;
    } else {
      if (value === 0) oddZeros += 1;
      else if (value >= 9 && (value <= 13 || value >= 32)) oddPrintable += 1;
    }
  }
  const half = Math.max(1, Math.floor(sample.length / 2));
  const utf16Pattern =
    (oddZeros / half > 0.65 &&
      evenPrintable / half > 0.55 &&
      evenZeros / half < 0.2) ||
    (evenZeros / half > 0.65 &&
      oddPrintable / half > 0.55 &&
      oddZeros / half < 0.2);
  return utf16Pattern || (zeros === 0 && controls / sample.length < 0.015);
}

function xmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, number: string) =>
      String.fromCodePoint(Number.parseInt(number, 10)),
    )
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function cleanXmlText(xml: string): string {
  return xmlEntities(
    xml
      .replace(/<w:tab\b[^>]*\/>/g, "\t")
      .replace(/<w:br\b[^>]*\/>/g, "\n")
      .replace(/<\/w:tc>/g, "\t")
      .replace(/<\/w:tr>/g, "\n")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<\/a:p>/g, "\n")
      .replace(/<\/text:p>/g, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function safeArchiveName(name: string): boolean {
  const normalized = name.replace(/\\/g, "/");
  return (
    Boolean(normalized) &&
    !normalized.startsWith("/") &&
    !normalized.split("/").includes("..") &&
    !normalized.includes("\u0000")
  );
}

function findEndOfCentralDirectory(data: Buffer): number {
  const minimum = Math.max(0, data.length - 65_557);
  for (let index = data.length - 22; index >= minimum; index -= 1) {
    if (data.readUInt32LE(index) === 0x06054b50) return index;
  }
  return -1;
}

function readZipEntries(data: Buffer): ZipEntry[] {
  const eocd = findEndOfCentralDirectory(data);
  if (eocd < 0) throw new Error("ZIP central directory was not found.");
  const declaredCount = data.readUInt16LE(eocd + 10);
  const centralOffset = data.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  let offset = centralOffset;
  for (
    let index = 0;
    index < Math.min(declaredCount, MAX_ARCHIVE_ENTRIES) &&
    offset + 46 <= data.length;
    index += 1
  ) {
    if (data.readUInt32LE(offset) !== 0x02014b50) break;
    const flags = data.readUInt16LE(offset + 8);
    const method = data.readUInt16LE(offset + 10);
    const compressedSize = data.readUInt32LE(offset + 20);
    const uncompressedSize = data.readUInt32LE(offset + 24);
    const nameLength = data.readUInt16LE(offset + 28);
    const extraLength = data.readUInt16LE(offset + 30);
    const commentLength = data.readUInt16LE(offset + 32);
    const localOffset = data.readUInt32LE(offset + 42);
    const name = data
      .subarray(offset + 46, offset + 46 + nameLength)
      .toString(flags & 0x800 ? "utf8" : "latin1");
    if (safeArchiveName(name))
      entries.push({
        name,
        method,
        compressedSize,
        uncompressedSize,
        localOffset,
        flags,
      });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function extractZipEntry(data: Buffer, entry: ZipEntry): Buffer {
  if (entry.flags & 1)
    throw new Error("Encrypted ZIP entries are not supported.");
  if (entry.uncompressedSize > MAX_ARCHIVE_OUTPUT_BYTES)
    throw new Error("Archive entry exceeds the extraction limit.");
  const offset = entry.localOffset;
  if (offset + 30 > data.length || data.readUInt32LE(offset) !== 0x04034b50)
    throw new Error("Invalid ZIP local entry.");
  const nameLength = data.readUInt16LE(offset + 26);
  const extraLength = data.readUInt16LE(offset + 28);
  const start = offset + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (end > data.length) throw new Error("Truncated ZIP entry.");
  const compressed = data.subarray(start, end);
  if (entry.method === 0) return Buffer.from(compressed);
  if (entry.method === 8)
    return inflateRawSync(compressed, {
      maxOutputLength: MAX_ARCHIVE_OUTPUT_BYTES,
    });
  throw new Error(`Unsupported ZIP compression method ${entry.method}.`);
}

function zipMap(data: Buffer): {
  entries: ZipEntry[];
  files: Map<string, Buffer>;
} {
  const entries = readZipEntries(data);
  const files = new Map<string, Buffer>();
  let extracted = 0;
  for (const entry of entries) {
    if (entry.name.endsWith("/") || entry.uncompressedSize > 8 * 1024 * 1024)
      continue;
    try {
      const value = extractZipEntry(data, entry);
      extracted += value.byteLength;
      if (extracted > MAX_ARCHIVE_OUTPUT_BYTES) break;
      files.set(entry.name, value);
    } catch {
      
    }
  }
  return { entries, files };
}

function extractDocx(files: Map<string, Buffer>): string {
  const names = [...files.keys()]
    .filter((name) =>
      /^(?:word\/(?:document|footnotes|endnotes)\.xml|word\/header\d+\.xml|word\/footer\d+\.xml)$/i.test(
        name,
      ),
    )
    .sort((a, b) =>
      a === "word/document.xml"
        ? -1
        : b === "word/document.xml"
          ? 1
          : a.localeCompare(b),
    );
  return names
    .map((name) => {
      const text = cleanXmlText(files.get(name)!.toString("utf8"));
      return text ? `## ${name}\n${text}` : "";
    })
    .filter(Boolean)
    .join("\n\n");
}

function extractPptx(files: Map<string, Buffer>): string {
  const slides = [...files.keys()]
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort(
      (a, b) => Number(a.match(/(\d+)/)?.[1]) - Number(b.match(/(\d+)/)?.[1]),
    );
  return slides
    .map((name, index) => {
      const xml = files.get(name)!.toString("utf8");
      const text = [...xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)]
        .map((match) => xmlEntities(match[1]))
        .join("\n")
        .trim();
      return `## Slide ${index + 1}\n${text || "[No extractable text]"}`;
    })
    .join("\n\n");
}

function columnIndex(reference: string): number {
  const letters = reference.match(/^[A-Z]+/i)?.[0].toUpperCase() ?? "A";
  let result = 0;
  for (const letter of letters)
    result = result * 26 + letter.charCodeAt(0) - 64;
  return Math.max(0, result - 1);
}

function markdownCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>").trim();
}

function markdownTable(
  rows: string[][],
  maxRows = 35,
  maxColumns = 18,
): string {
  const selected = rows
    .slice(0, maxRows)
    .map((row) => row.slice(0, maxColumns));
  const width = Math.max(1, ...selected.map((row) => row.length));
  const normalized = selected.map((row) =>
    Array.from({ length: width }, (_, index) => markdownCell(row[index] ?? "")),
  );
  const header =
    normalized[0] ??
    Array.from({ length: width }, (_, index) => `Column ${index + 1}`);
  const body = normalized.slice(1);
  const lines = [
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...body.map((row) => `| ${row.join(" | ")} |`),
  ];
  if (rows.length > maxRows)
    lines.push(`\n[${rows.length - maxRows} additional rows omitted]`);
  return lines.join("\n");
}

function extractXlsx(files: Map<string, Buffer>): string {
  const sharedXml = files.get("xl/sharedStrings.xml")?.toString("utf8") ?? "";
  const shared = [
    ...sharedXml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g),
  ].map((match) =>
    xmlEntities(
      [...match[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
        .map((part) => part[1])
        .join(""),
    ),
  );
  const sheetNames = [...files.keys()]
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort(
      (a, b) => Number(a.match(/(\d+)/)?.[1]) - Number(b.match(/(\d+)/)?.[1]),
    );
  return sheetNames
    .slice(0, 12)
    .map((name, sheetIndex) => {
      const xml = files.get(name)!.toString("utf8");
      const rows: string[][] = [];
      for (const rowMatch of xml.matchAll(
        /<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g,
      )) {
        const row: string[] = [];
        for (const cell of rowMatch[1].matchAll(
          /<c\b([^>]*)>([\s\S]*?)<\/c>/g,
        )) {
          const attributes = cell[1];
          const body = cell[2];
          const reference = /\br="([^"]+)"/.exec(attributes)?.[1] ?? "A1";
          const type = /\bt="([^"]+)"/.exec(attributes)?.[1] ?? "";
          const raw = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "";
          const inline = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/.exec(body)?.[1];
          const formula = /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(body)?.[1];
          let value =
            inline !== undefined ? xmlEntities(inline) : xmlEntities(raw);
          if (type === "s") value = shared[Number(raw)] ?? value;
          if (type === "b") value = raw === "1" ? "TRUE" : "FALSE";
          if (formula)
            value = `${value}${value ? " " : ""}[formula: =${xmlEntities(formula)}]`;
          row[columnIndex(reference)] = value;
        }
        rows.push(row);
        if (rows.length >= 200) break;
      }
      return `## Worksheet ${sheetIndex + 1}\n${markdownTable(rows)}`;
    })
    .join("\n\n");
}

function pdfString(value: string): string {
  return value
    .replace(/\\([0-7]{1,3})/g, (_, octal: string) =>
      String.fromCharCode(Number.parseInt(octal, 8)),
    )
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\b/g, "\b")
    .replace(/\\f/g, "\f")
    .replace(/\\([()\\])/g, "$1");
}

function extractPdfText(data: Buffer): {
  text: string;
  pages: number;
  title?: string;
} {
  const raw = data.toString("latin1");
  const pages = (raw.match(/\/Type\s*\/Page\b/g) ?? []).length;
  const titleRaw = /\/Title\s*\(((?:\\.|[^\\)])*)\)/.exec(raw)?.[1];
  const chunks: string[] = [];
  const collect = (source: string): void => {
    for (const section of source.matchAll(/BT([\s\S]*?)ET/g)) {
      const body = section[1];
      for (const text of body.matchAll(/\(((?:\\.|[^\\)])*)\)\s*(?:Tj|'|")/g))
        chunks.push(pdfString(text[1]));
      for (const array of body.matchAll(/\[([\s\S]*?)\]\s*TJ/g)) {
        const value = [...array[1].matchAll(/\(((?:\\.|[^\\)])*)\)/g)]
          .map((part) => pdfString(part[1]))
          .join("");
        if (value) chunks.push(value);
      }
    }
  };
  collect(raw);
  for (const stream of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const prefix = raw.slice(Math.max(0, stream.index! - 400), stream.index);
    if (!/\/FlateDecode\b/.test(prefix)) continue;
    try {
      collect(inflateSync(Buffer.from(stream[1], "latin1")).toString("latin1"));
    } catch {
      
    }
  }
  return {
    text: chunks
      .join("\n")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    pages,
    ...(titleRaw ? { title: pdfString(titleRaw) } : {}),
  };
}

function csvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell);
      if (row.some((value) => value.length)) rows.push(row);
      row = [];
      cell = "";
      if (rows.length >= 500) break;
    } else cell += char;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function printableStrings(data: Buffer): string[] {
  const latin = data.toString("latin1");
  const ascii = latin.match(/[\x20-\x7e]{5,}/g) ?? [];
  const utf16: string[] = [];
  for (const match of latin.matchAll(/(?:[\x20-\x7e]\x00){5,}/g))
    utf16.push(Buffer.from(match[0], "latin1").toString("utf16le"));
  return [...new Set([...ascii, ...utf16])]
    .map((value) => value.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .slice(0, 240);
}

function hexDump(data: Buffer, bytes = 512): string {
  const lines: string[] = [];
  const value = data.subarray(0, bytes);
  for (let offset = 0; offset < value.length; offset += 16) {
    const row = value.subarray(offset, offset + 16);
    const hex = [...row]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join(" ")
      .padEnd(47);
    const ascii = [...row]
      .map((byte) =>
        byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : ".",
      )
      .join("");
    lines.push(`${offset.toString(16).padStart(8, "0")}  ${hex}  |${ascii}|`);
  }
  return lines.join("\n");
}

function binaryFormat(data: Buffer): { kind: string; details: string[] } {
  const details: string[] = [];
  if (data.subarray(0, 4).toString("ascii") === "\x7fELF") {
    const little = data[5] !== 2;
    const read16 = (offset: number) =>
      little ? data.readUInt16LE(offset) : data.readUInt16BE(offset);
    const kind =
      data[4] === 2 ? "ELF 64-bit executable" : "ELF 32-bit executable";
    details.push(
      `Endianness: ${little ? "little" : "big"}`,
      `Machine: 0x${read16(18).toString(16)}`,
    );
    return { kind, details };
  }
  if (data.subarray(0, 2).toString("ascii") === "MZ" && data.length >= 64) {
    const peOffset = data.readUInt32LE(60);
    if (
      peOffset + 24 <= data.length &&
      data.subarray(peOffset, peOffset + 4).toString("binary") ===
        "PE\u0000\u0000"
    ) {
      details.push(
        `Machine: 0x${data.readUInt16LE(peOffset + 4).toString(16)}`,
        `Sections: ${data.readUInt16LE(peOffset + 6)}`,
        `Timestamp: ${new Date(data.readUInt32LE(peOffset + 8) * 1000).toISOString()}`,
      );
      return { kind: "Windows PE executable", details };
    }
    return { kind: "DOS/Windows executable", details };
  }
  if (data.subarray(0, 16).toString("ascii") === "SQLite format 3\u0000") {
    details.push(`Page size: ${data.readUInt16BE(16) || 65_536} bytes`);
    return { kind: "SQLite database", details };
  }
  if (
    data
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    data.length >= 24
  ) {
    details.push(
      `Dimensions: ${data.readUInt32BE(16)} × ${data.readUInt32BE(20)}`,
    );
    return { kind: "PNG image", details };
  }
  if (
    data
      .subarray(0, 6)
      .toString("ascii")
      .match(/^GIF8[79]a$/) &&
    data.length >= 10
  ) {
    details.push(
      `Dimensions: ${data.readUInt16LE(6)} × ${data.readUInt16LE(8)}`,
    );
    return { kind: "GIF image", details };
  }
  if (data.subarray(0, 4).toString("ascii") === "%PDF")
    return { kind: "PDF document", details };
  if (data.subarray(0, 4).toString("hex") === "504b0304")
    return { kind: "ZIP archive", details };
  if (data.subarray(0, 2).toString("hex") === "1f8b")
    return { kind: "Gzip archive", details };
  return { kind: "Binary file", details };
}

function baseMetadata(
  data: Buffer,
  digest: string,
): Record<string, string | number | boolean> {
  return {
    bytes: data.byteLength,
    sha256: digest,
    entropyBitsPerByte: entropy(data),
  };
}

function analyzeText(
  name: string,
  data: Buffer,
  digest: string,
): AttachmentAnalysis {
  const text = decodeText(data);
  const ext = extension(name);
  const lines = text ? text.split(/\r?\n/).length : 0;
  const metadata = {
    ...baseMetadata(data, digest),
    lines,
    encoding:
      data[0] === 0xff && data[1] === 0xfe ? "UTF-16LE" : "UTF-8/compatible",
  };
  if (ext === "json") {
    try {
      const parsed = JSON.parse(text) as unknown;
      const shape = Array.isArray(parsed)
        ? `array with ${parsed.length} item(s)`
        : parsed && typeof parsed === "object"
          ? `object with ${Object.keys(parsed as object).length} top-level key(s)`
          : typeof parsed;
      return {
        ok: true,
        kind: "JSON",
        summary: `${name}: valid JSON, ${shape}.`,
        content: bounded(JSON.stringify(parsed, null, 2)),
        metadata,
        warnings: [],
      };
    } catch (error) {
      return {
        ok: true,
        kind: "Text / malformed JSON",
        summary: `${name}: text file with invalid JSON.`,
        content: bounded(text),
        metadata,
        warnings: [
          error instanceof Error ? error.message : "JSON parse failed",
        ],
      };
    }
  }
  if (ext === "csv" || ext === "tsv") {
    const delimiter = ext === "tsv" ? "\t" : ",";
    const rows = csvRows(text, delimiter);
    return {
      ok: true,
      kind: ext.toUpperCase(),
      summary: `${name}: ${rows.length} parsed row(s), ${Math.max(0, ...rows.map((row) => row.length))} column(s).`,
      content: bounded(markdownTable(rows, 60, 24)),
      metadata,
      warnings:
        rows.length >= 500 ? ["Only the first 500 rows were parsed."] : [],
    };
  }
  return {
    ok: true,
    kind: "Text",
    summary: `${name}: ${lines} line(s) of readable text.`,
    content: bounded(text),
    metadata,
    warnings: [],
  };
}

function analyzeZip(
  name: string,
  data: Buffer,
  digest: string,
): AttachmentAnalysis {
  const { entries, files } = zipMap(data);
  const ext = extension(name);
  let kind = "ZIP archive";
  let content = "";
  const warnings: string[] = [];
  if (ext === "docx" || files.has("word/document.xml")) {
    kind = "Word document (DOCX)";
    content = extractDocx(files);
  } else if (ext === "xlsx" || files.has("xl/workbook.xml")) {
    kind = "Excel workbook (XLSX)";
    content = extractXlsx(files);
  } else if (ext === "pptx" || files.has("ppt/presentation.xml")) {
    kind = "PowerPoint presentation (PPTX)";
    content = extractPptx(files);
  } else if (ext === "epub" || files.has("META-INF/container.xml")) {
    kind = "EPUB document";
    content = [...files.entries()]
      .filter(([path]) => /\.(?:xhtml|html|htm)$/i.test(path))
      .slice(0, 40)
      .map(
        ([path, value]) =>
          `## ${path}\n${cleanXmlText(value.toString("utf8"))}`,
      )
      .join("\n\n");
  }
  if (!content) {
    content = [
      "## Archive inventory",
      ...entries
        .slice(0, 300)
        .map((entry) => `- ${entry.name} — ${entry.uncompressedSize} bytes`),
    ].join("\n");
  }
  if (entries.length >= MAX_ARCHIVE_ENTRIES)
    warnings.push(
      `Archive listing was limited to ${MAX_ARCHIVE_ENTRIES} entries.`,
    );
  if (!content.trim()) warnings.push("No readable document text was found.");
  return {
    ok: true,
    kind,
    summary: `${name}: ${kind}, ${entries.length} archive entry/entries.`,
    content: bounded(content || "[No extractable text]"),
    metadata: { ...baseMetadata(data, digest), archiveEntries: entries.length },
    warnings,
  };
}

export async function analyzeAttachment(
  request: AttachmentAnalysisRequest,
): Promise<AttachmentAnalysis> {
  try {
    const data = await loadAttachment(request);
    const digest = sha256(data);
    const key = `${digest}:${request.name}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const ext = extension(request.name);
    let result: AttachmentAnalysis;
    if (
      data.subarray(0, 4).toString("hex") === "504b0304" ||
      ["docx", "xlsx", "pptx", "epub", "zip"].includes(ext)
    ) {
      result = analyzeZip(request.name, data, digest);
    } else if (
      data.subarray(0, 4).toString("ascii") === "%PDF" ||
      ext === "pdf"
    ) {
      const pdf = extractPdfText(data);
      const warnings = pdf.text
        ? []
        : [
            "No embedded text was found; the PDF may be scanned or use custom font encoding.",
          ];
      result = {
        ok: true,
        kind: "PDF document",
        summary: `${request.name}: PDF${pdf.pages ? `, ${pdf.pages} page(s)` : ""}${pdf.title ? `, title “${pdf.title}”` : ""}.`,
        content: bounded(pdf.text || "[No directly extractable PDF text]"),
        metadata: {
          ...baseMetadata(data, digest),
          pages: pdf.pages,
          ...(pdf.title ? { title: pdf.title } : {}),
        },
        warnings,
      };
    } else if (data.subarray(0, 2).toString("hex") === "1f8b") {
      const unpacked = gunzipSync(data, {
        maxOutputLength: MAX_ARCHIVE_OUTPUT_BYTES,
      });
      result = looksTextual(unpacked)
        ? analyzeText(request.name.replace(/\.gz$/i, ""), unpacked, digest)
        : {
            ok: true,
            kind: "Gzip archive",
            summary: `${request.name}: gzip archive containing ${unpacked.byteLength} decompressed bytes.`,
            content: `## Printable strings\n${printableStrings(unpacked).join("\n")}\n\n## Hex preview\n\`\`\`text\n${hexDump(unpacked)}\n\`\`\``,
            metadata: {
              ...baseMetadata(data, digest),
              decompressedBytes: unpacked.byteLength,
            },
            warnings: [],
          };
    } else if (looksTextual(data)) {
      result = analyzeText(request.name, data, digest);
    } else {
      const format = binaryFormat(data);
      const strings = printableStrings(data);
      result = {
        ok: true,
        kind: format.kind,
        summary: `${request.name}: ${format.kind}, ${data.byteLength} bytes.`,
        content: bounded(
          [
            "## Binary metadata",
            ...format.details.map((detail) => `- ${detail}`),
            `- SHA-256: ${digest}`,
            `- Entropy: ${entropy(data)} bits/byte`,
            "",
            "## Printable strings",
            strings.length
              ? strings.map((value) => `- ${value}`).join("\n")
              : "[No printable strings found]",
            "",
            "## Hex preview (first 512 bytes)",
            "```text",
            hexDump(data),
            "```",
          ].join("\n"),
        ),
        metadata: baseMetadata(data, digest),
        warnings: [
          "Binary inspection is structural and does not execute the file.",
        ],
      };
    }
    cache.set(key, result);
    if (cache.size > 32) cache.delete(cache.keys().next().value as string);
    return result;
  } catch (error) {
    return {
      ok: false,
      kind: "Unknown attachment",
      summary: `${request.name}: analysis failed.`,
      content: "",
      metadata: {},
      warnings: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function registerAttachmentParser(ipcMain_: IpcMain): void {
  void ipcMain_;
  handleIpc(
    "attachments:analyze",
    (_event, request: AttachmentAnalysisRequest) => analyzeAttachment(request),
  );
}
