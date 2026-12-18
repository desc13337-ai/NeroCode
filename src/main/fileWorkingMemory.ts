import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import Store from "electron-store";

interface FileMemoryEntry {
  path: string;
  fingerprint: string | null;
  lineCount: number;
  symbols: string[];
  imports?: string[];
  keywords?: string[];
  outline?: string[];
  autoSummary?: string;
  summary: string;
  lastReadAt: number;
  updatedAt: number;
  validatedAt?: number;
}

interface ProjectFileMemory {
  root: string;
  updatedAt: number;
  files: Record<string, FileMemoryEntry>;
}

interface FileMemoryState {
  projects: Record<string, ProjectFileMemory>;
}

const MAX_PROJECTS = 24;
const MAX_FILES_PER_PROJECT = 80;
const MAX_CONTEXT_FILES = 8;
const MAX_CONTEXT_CHARS = 12_000;
const MAX_SUMMARY_CHARS = 1_400;
const MAX_SYMBOLS = 80;
const MAX_IMPORTS = 30;
const MAX_KEYWORDS = 90;
const FINGERPRINT_RECHECK_MS = 15_000;
const REMOTE_MEMORY_MAX_AGE_MS = 24 * 60 * 60 * 1_000;
const REMOTE_ROOT = /^ssh:\/\//i;

const STOP_WORDS = new Set([
  "this",
  "that",
  "with",
  "from",
  "function",
  "return",
  "const",
  "let",
  "var",
  "class",
  "interface",
  "type",
  "export",
  "import",
  "default",
  "async",
  "await",
  "true",
  "false",
  "string",
  "number",
  "boolean",
  "undefined",
  "null",
  "public",
  "private",
  "protected",
  "как",
  "что",
  "это",
  "для",
  "или",
  "при",
  "все",
  "его",
  "она",
  "они",
  "есть",
  "будет",
]);

const store = new Store<FileMemoryState>({
  name: "crab-agent-file-memory",
  defaults: { projects: {} },
});

function projectKey(root: string): string {
  const normalized = root.trim().replace(/\\/g, "/").replace(/\/$/, "");
  return createHash("sha256").update(normalized).digest("hex").slice(0, 24);
}

function normalizeTrackedPath(root: string, filePath: string): string {
  const clean = filePath.trim();
  if (!clean) return "";
  if (REMOTE_ROOT.test(root)) return clean.replace(/\\/g, "/");
  const absolute = isAbsolute(clean) ? resolve(clean) : resolve(root, clean);
  const rel = relative(resolve(root), absolute);
  if (rel && !rel.startsWith("..") && !isAbsolute(rel))
    return rel.replace(/\\/g, "/");
  return absolute.replace(/\\/g, "/");
}

function absoluteTrackedPath(root: string, filePath: string): string | null {
  if (!root || REMOTE_ROOT.test(root)) return null;
  return isAbsolute(filePath) ? resolve(filePath) : resolve(root, filePath);
}

export async function getFileFingerprint(
  root: string,
  filePath: string,
): Promise<string | null> {
  const absolute = absoluteTrackedPath(root, filePath);
  if (!absolute) return null;
  try {
    const stat = await fs.stat(absolute);
    return stat.isFile() ? `${stat.size}:${Math.trunc(stat.mtimeMs)}` : null;
  } catch {
    return null;
  }
}

function cleanSummary(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(
      /\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|AKIA[A-Z0-9]{16})\b/g,
      "[redacted secret]",
    )
    .replace(
      /\b(password|token|api[_ -]?key|secret)\s*[:=]\s*[^\s,;]+/gi,
      "$1=[redacted]",
    )
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_SUMMARY_CHARS);
}

function sourceLines(numberedText: string): string[] {
  return numberedText
    .split("\n")
    .map((line) => line.replace(/^\s*\d+\s{2}/, ""));
}

function extractStructure(lines: string[]): {
  symbols: string[];
  imports: string[];
  outline: string[];
} {
  const symbolSet = new Set<string>();
  const importSet = new Set<string>();
  const outline: string[] = [];
  const declaration =
    /^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(class|interface|type|enum|function|const|let|var|def|fn|struct|trait)\s+([A-Za-z_$][\w$]*)/;
  const importPatterns = [
    /\bfrom\s+["']([^"']+)["']/,
    /\brequire\(\s*["']([^"']+)["']\s*\)/,
    /^\s*import\s+["']([^"']+)["']/,
    /^\s*from\s+([\w.]+)\s+import\b/,
    /^\s*use\s+([^;]+);/,
  ];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const match = line.match(declaration);
    if (match && symbolSet.size < MAX_SYMBOLS) {
      const symbol = `${match[1]} ${match[2]}`;
      symbolSet.add(symbol);
      if (outline.length < 24)
        outline.push(`L${index + 1}: ${line.trim().slice(0, 180)}`);
    }
    if (importSet.size < MAX_IMPORTS) {
      for (const pattern of importPatterns) {
        const imported = line.match(pattern)?.[1]?.trim();
        if (imported) importSet.add(imported);
      }
    }
  }
  return { symbols: [...symbolSet], imports: [...importSet], outline };
}

function searchableTokens(value: string): Set<string> {
  const out = new Set<string>();
  for (const raw of value.toLocaleLowerCase().match(/[\p{L}\p{N}_$.-]{2,}/gu) ??
    []) {
    const token = raw.replace(/^[._-]+|[._-]+$/g, "");
    if (!token || STOP_WORDS.has(token)) continue;
    out.add(token);
    if (token.length >= 7) out.add(token.slice(0, 6));
  }
  return out;
}

function extractKeywords(
  path: string,
  lines: string[],
  symbols: string[],
  imports: string[],
): string[] {
  const counts = new Map<string, number>();
  const add = (value: string, weight = 1): void => {
    for (const token of searchableTokens(value))
      counts.set(token, (counts.get(token) ?? 0) + weight);
  };
  add(path, 8);
  symbols.forEach((value) => add(value, 6));
  imports.forEach((value) => add(value, 4));
  add(lines.slice(0, 500).join("\n").slice(0, 30_000));
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, MAX_KEYWORDS)
    .map(([token]) => token);
}

function buildAutoSummary(
  lineCount: number,
  symbols: string[],
  imports: string[],
): string {
  const parts = [`${lineCount} lines`];
  if (symbols.length) parts.push(`declares ${symbols.slice(0, 18).join(", ")}`);
  if (imports.length)
    parts.push(`depends on ${imports.slice(0, 12).join(", ")}`);
  return parts.join("; ").slice(0, MAX_SUMMARY_CHARS);
}

function persistProjects(projects: Record<string, ProjectFileMemory>): void {
  const kept = Object.fromEntries(
    Object.entries(projects)
      .sort(([, a], [, b]) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_PROJECTS),
  );
  store.set("projects", kept);
}

function upsertProject(
  root: string,
  update: (project: ProjectFileMemory) => void,
): void {
  if (!root) return;
  const projects = { ...store.get("projects") };
  const key = projectKey(root);
  const previous = projects[key];
  const project: ProjectFileMemory = previous
    ? { ...previous, files: { ...previous.files } }
    : { root, updatedAt: Date.now(), files: {} };
  update(project);
  project.updatedAt = Date.now();
  project.files = Object.fromEntries(
    Object.entries(project.files)
      .sort(([, a], [, b]) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_FILES_PER_PROJECT),
  );
  projects[key] = project;
  persistProjects(projects);
}

export async function rememberFileRead(
  root: string,
  filePath: string,
  numberedText: string,
): Promise<void> {
  const path = normalizeTrackedPath(root, filePath);
  if (!root || !path || /^(?:Error|Retry):/i.test(numberedText.trim())) return;
  const fingerprint = await getFileFingerprint(root, path);
  const lines = sourceLines(numberedText);
  const { symbols, imports, outline } = extractStructure(lines);
  const keywords = extractKeywords(path, lines, symbols, imports);
  const now = Date.now();
  upsertProject(root, (project) => {
    const previous = project.files[path];
    const sameVersion = previous && previous.fingerprint === fingerprint;
    project.files[path] = {
      path,
      fingerprint,
      lineCount: lines.length,
      symbols,
      imports,
      keywords,
      outline,
      autoSummary: buildAutoSummary(lines.length, symbols, imports),
      summary: sameVersion ? previous.summary : "",
      lastReadAt: now,
      updatedAt: now,
      validatedAt: now,
    };
  });
}

export async function rememberFileInsight(
  root: string,
  filePath: string,
  summary: string,
): Promise<boolean> {
  const path = normalizeTrackedPath(root, filePath);
  const clean = cleanSummary(summary);
  if (!root || !path || !clean) return false;
  const fingerprint = await getFileFingerprint(root, path);
  const now = Date.now();
  upsertProject(root, (project) => {
    const previous = project.files[path];
    const sameVersion = previous && previous.fingerprint === fingerprint;
    project.files[path] = {
      path,
      fingerprint,
      lineCount: sameVersion ? previous.lineCount : 0,
      symbols: sameVersion ? previous.symbols : [],
      imports: sameVersion ? (previous.imports ?? []) : [],
      keywords: sameVersion
        ? (previous.keywords ?? [])
        : [...searchableTokens(`${path} ${clean}`)],
      outline: sameVersion ? (previous.outline ?? []) : [],
      autoSummary: sameVersion ? (previous.autoSummary ?? "") : "",
      summary: clean,
      lastReadAt: sameVersion ? previous.lastReadAt : now,
      updatedAt: now,
      validatedAt: now,
    };
  });
  return true;
}

export function forgetFileWorkingMemory(root: string, filePath: string): void {
  const path = normalizeTrackedPath(root, filePath);
  if (!root || !path) return;
  upsertProject(root, (project) => {
    delete project.files[path];
  });
}

function relevance(entry: FileMemoryEntry, queryTokens: Set<string>): number {
  if (queryTokens.size === 0)
    return 1 / (1 + (Date.now() - entry.updatedAt) / 3_600_000);
  const path = entry.path.toLocaleLowerCase();
  const haystack = new Set([
    ...(entry.keywords ?? []),
    ...searchableTokens(
      `${entry.summary} ${entry.autoSummary ?? ""} ${entry.symbols.join(" ")}`,
    ),
  ]);
  let score = 0;
  for (const token of queryTokens) {
    if (path.includes(token)) score += 18;
    if (haystack.has(token)) score += 8;
    else if (
      [...haystack].some(
        (item) => item.startsWith(token) || token.startsWith(item),
      )
    )
      score += 3;
  }
  const ageHours = Math.max(0, Date.now() - entry.updatedAt) / 3_600_000;
  return score + Math.min(2, 2 / (1 + ageHours / 24));
}

export async function buildFileWorkingMemoryContext(
  root: string,
  query = "",
): Promise<string> {
  if (!root) return "";
  const projects = { ...store.get("projects") };
  const key = projectKey(root);
  const project = projects[key];
  if (!project) return "";

  const queryTokens = searchableTokens(query);
  const ranked = Object.values(project.files)
    .map((entry) => ({ entry, score: relevance(entry, queryTokens) }))
    .filter((item) => queryTokens.size === 0 || item.score > 2.1)
    .sort((a, b) => b.score - a.score || b.entry.updatedAt - a.entry.updatedAt)
    .slice(0, MAX_CONTEXT_FILES * 2);
  if (ranked.length === 0) return "";

  const valid: FileMemoryEntry[] = [];
  let changed = false;
  const now = Date.now();
  for (const { entry } of ranked) {
    if (REMOTE_ROOT.test(root)) {
      if (now - entry.updatedAt > REMOTE_MEMORY_MAX_AGE_MS) {
        delete project.files[entry.path];
        changed = true;
        continue;
      }
    } else if (
      !entry.validatedAt ||
      now - entry.validatedAt > FINGERPRINT_RECHECK_MS
    ) {
      const current = await getFileFingerprint(root, entry.path);
      if (!current || current !== entry.fingerprint) {
        delete project.files[entry.path];
        changed = true;
        continue;
      }
      entry.validatedAt = now;
      changed = true;
    }
    valid.push(entry);
    if (valid.length >= MAX_CONTEXT_FILES) break;
  }
  if (changed) {
    project.updatedAt = now;
    projects[key] = project;
    persistProjects(projects);
  }
  if (valid.length === 0) return "";

  const lines = [
    "# Relevant verified file memory",
    "Only entries relevant to the current request are shown. Local fingerprints were checked recently.",
    "Use these conclusions instead of reopening unchanged files. Read only when exact source text is required or the summary is insufficient.",
  ];
  for (const entry of valid) {
    const verification = REMOTE_ROOT.test(root)
      ? "remote snapshot"
      : "unchanged";
    lines.push(
      `- ${entry.path} (${verification}${entry.lineCount ? `, ${entry.lineCount} lines` : ""})`,
    );
    if (entry.summary)
      lines.push(`  Learned: ${entry.summary.replace(/\n/g, " ")}`);
    if (entry.autoSummary) lines.push(`  Structure: ${entry.autoSummary}`);
    if (entry.outline?.length)
      lines.push(
        `  Key declarations: ${entry.outline.slice(0, 8).join(" | ")}`,
      );
    if (lines.join("\n").length >= MAX_CONTEXT_CHARS) break;
  }
  return lines.join("\n").slice(0, MAX_CONTEXT_CHARS);
}
