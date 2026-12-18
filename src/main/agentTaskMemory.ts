import type { ToolResult } from "./agentTools";

export interface TaskToolMemory {
  cache: Map<string, CachedToolResult>;
  failures: Map<string, FailedToolAttempt>;
  attempts: Map<string, number>;
  recentSignatures: string[];
  projectRevision: number;
  unknownRevision: number;
  pathRevisions: Map<string, number>;
}

interface CachedToolResult {
  scope: "path" | "project";
  path?: string;
  pathRevision: number;
  projectRevision: number;
  unknownRevision: number;
  fingerprint?: string | null;
  preview: string;
}

interface FailedToolAttempt {
  count: number;
  preview: string;
  projectRevision: number;
  unknownRevision: number;
}

const PATH_SCOPED_TOOLS = new Set([
  "read_file",
  "get_file_outline",
  "get_ast_tree",
  "get_symbol_scope",
  "lsp_diagnostics",
  "lsp_find_references",
  "lsp_goto_definition",
  "load_skill",
]);

const PROJECT_SCOPED_TOOLS = new Set([
  "list_dir",
  "search",
  "find_symbol_definition",
  "find_symbol_references",
  "codebase_map",
  "read_memory",
  "list_skills",
  "list_mcp_servers",
  "mcp_list_tools",
  "load_plugin_command",
  "load_plugin_skill",
  "list_ssh_hosts",
  "github_status",
]);

const STRUCTURAL_AFTER_FULL_READ = new Set([
  "get_file_outline",
  "get_ast_tree",
  "get_symbol_scope",
]);

const PRESENTATION_ONLY_KEYS = new Set([
  "context_lines",
  "max_results",
  "limit",
]);
const MAX_RECENT_SIGNATURES = 18;
const MAX_PREVIEW_CHARS = 1_200;

function normalizePath(value: unknown): string {
  const normalized = String(value ?? "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function normalizeValue(key: string, value: unknown): unknown {
  if (value === undefined || PRESENTATION_ONLY_KEYS.has(key)) return undefined;
  if (key === "path" || key === "from" || key === "to" || key === "target") {
    return normalizePath(value);
  }
  if (Array.isArray(value))
    return value.map((item) => normalizeValue("", item));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .flatMap(([nestedKey, nestedValue]) => {
          const normalized = normalizeValue(nestedKey, nestedValue);
          return normalized === undefined ? [] : [[nestedKey, normalized]];
        }),
    );
  }
  return typeof value === "string" ? value.trim() : value;
}

function signature(name: string, input: Record<string, unknown>): string {
  return `${name}:${JSON.stringify(normalizeValue("", input))}`;
}

function toolScope(
  name: string,
  input: Record<string, unknown>,
): { scope: "path" | "project"; path?: string } | null {
  if (PATH_SCOPED_TOOLS.has(name)) {
    const path = normalizePath(input.path ?? input.name);
    return path ? { scope: "path", path } : { scope: "project" };
  }
  return PROJECT_SCOPED_TOOLS.has(name) ? { scope: "project" } : null;
}

function preview(text: string): string {
  const clean = text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .trim();
  if (clean.length <= MAX_PREVIEW_CHARS) return clean;
  const tail = 320;
  return `${clean.slice(0, MAX_PREVIEW_CHARS - tail - 32)}\n… [cached result clipped] …\n${clean.slice(-tail)}`;
}

function entryIsCurrent(
  memory: TaskToolMemory,
  entry: CachedToolResult,
  fingerprint?: string | null,
): boolean {
  if (entry.unknownRevision !== memory.unknownRevision) return false;
  if (
    entry.scope === "project" &&
    entry.projectRevision !== memory.projectRevision
  )
    return false;
  if (
    entry.scope === "path" &&
    entry.path &&
    entry.pathRevision !== (memory.pathRevisions.get(entry.path) ?? 0)
  )
    return false;
  if (
    fingerprint !== undefined &&
    entry.fingerprint !== undefined &&
    fingerprint !== entry.fingerprint
  )
    return false;
  return true;
}

function rememberAttempt(
  memory: TaskToolMemory,
  callSignature: string,
): number {
  const count = (memory.attempts.get(callSignature) ?? 0) + 1;
  memory.attempts.set(callSignature, count);
  memory.recentSignatures.push(callSignature);
  if (memory.recentSignatures.length > MAX_RECENT_SIGNATURES) {
    memory.recentSignatures.splice(
      0,
      memory.recentSignatures.length - MAX_RECENT_SIGNATURES,
    );
  }
  return count;
}

export function createTaskToolMemory(): TaskToolMemory {
  return {
    cache: new Map(),
    failures: new Map(),
    attempts: new Map(),
    recentSignatures: [],
    projectRevision: 0,
    unknownRevision: 0,
    pathRevisions: new Map(),
  };
}

export function recallToolResult(
  memory: TaskToolMemory | undefined,
  name: string,
  input: Record<string, unknown>,
  fingerprint?: string | null,
): ToolResult | null {
  if (!memory) return null;
  const callSignature = signature(name, input);
  const attempt = rememberAttempt(memory, callSignature);
  const entry = memory.cache.get(callSignature);
  if (entry && entryIsCurrent(memory, entry, fingerprint)) {
    return {
      text:
        `WORKING_MEMORY_HIT: Reused the exact unchanged ${name} result; no new inspection was performed.` +
        (entry.preview ? `\nCached result summary:\n${entry.preview}` : "") +
        "\nContinue with the next necessary step and do not request the same evidence under another tool name.",
      memoryHit: true,
    };
  }

  const failed = memory.failures.get(callSignature);
  if (
    failed &&
    failed.count >= 2 &&
    failed.projectRevision === memory.projectRevision &&
    failed.unknownRevision === memory.unknownRevision
  ) {
    return {
      text:
        `LOOP_GUARD: ${name} already failed ${failed.count} times with the same arguments. ` +
        `Do not retry this call. Diagnose a different path or approach.\nLast failure: ${failed.preview}`,
      memoryHit: true,
    };
  }

  const path = normalizePath(input.path);
  if (path && STRUCTURAL_AFTER_FULL_READ.has(name)) {
    const readEntry = memory.cache.get(signature("read_file", { path }));
    if (readEntry && entryIsCurrent(memory, readEntry, fingerprint)) {
      return {
        text:
          `WORKING_MEMORY_HIT: ${path} was already read in full and is unchanged, so ${name} would duplicate known evidence. ` +
          "Use the earlier file content and continue.",
        memoryHit: true,
      };
    }
  }

  if (attempt >= 5) {
    return {
      text:
        `LOOP_GUARD: ${name} has been requested ${attempt} times with equivalent arguments in this task. ` +
        "Stop repeating it and use the evidence already collected.",
      memoryHit: true,
    };
  }
  return null;
}

export function rememberToolResult(
  memory: TaskToolMemory | undefined,
  name: string,
  input: Record<string, unknown>,
  result: ToolResult,
  fingerprint?: string | null,
): void {
  if (!memory || result.memoryHit || result.command || result.image) return;
  const callSignature = signature(name, input);
  const resultText = result.text.trim();
  if (/^(?:Error|Retry|Cancelled|LOOP_GUARD):/i.test(resultText)) {
    const previous = memory.failures.get(callSignature);
    memory.failures.set(callSignature, {
      count: (previous?.count ?? 0) + 1,
      preview: preview(resultText),
      projectRevision: memory.projectRevision,
      unknownRevision: memory.unknownRevision,
    });
    return;
  }
  memory.failures.delete(callSignature);
  const scope = toolScope(name, input);
  if (!scope) return;
  memory.cache.set(callSignature, {
    ...scope,
    pathRevision: scope.path ? (memory.pathRevisions.get(scope.path) ?? 0) : 0,
    projectRevision: memory.projectRevision,
    unknownRevision: memory.unknownRevision,
    fingerprint,
    preview: preview(resultText),
  });
}

function bumpPath(memory: TaskToolMemory, value: unknown): void {
  const path = normalizePath(value);
  if (!path) return;
  memory.pathRevisions.set(path, (memory.pathRevisions.get(path) ?? 0) + 1);
}

export function invalidateTaskToolMemory(
  memory: TaskToolMemory | undefined,
  name: string,
  input: Record<string, unknown>,
  mutated: boolean,
): void {
  if (!memory) return;
  const unknownMutation = name === "run_command";
  if (!mutated && !unknownMutation) return;
  memory.projectRevision += 1;
  if (unknownMutation || name === "create_dir") memory.unknownRevision += 1;
  bumpPath(memory, input.path);
  bumpPath(memory, input.from);
  bumpPath(memory, input.to);
  memory.failures.clear();
  memory.attempts.clear();
  memory.recentSignatures.length = 0;
}
