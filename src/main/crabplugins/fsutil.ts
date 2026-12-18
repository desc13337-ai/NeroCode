







import { spawn } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

 
export const MAX_CONFIG_BYTES = 2 * 1024 * 1024;
export const MAX_MARKDOWN_BYTES = 1024 * 1024;

export function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

export async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

export async function ensureDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

export async function readTextFile(
  path: string,
  maxBytes = MAX_MARKDOWN_BYTES,
): Promise<string | null> {
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size > maxBytes) return null;
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}





export function stripJsonComments(input: string): string {
  let out = "";
  let inString = false;
  let inLine = false;
  let inBlock = false;
  let escaped = false;

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    const next = input[index + 1];

    if (inLine) {
      if (char === "\n") {
        inLine = false;
        out += char;
      }
      continue;
    }
    if (inBlock) {
      if (char === "*" && next === "/") {
        inBlock = false;
        index += 1;
      }
      continue;
    }
    if (inString) {
      out += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      out += char;
      continue;
    }
    if (char === "/" && next === "/") {
      inLine = true;
      index += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      inBlock = true;
      index += 1;
      continue;
    }
    out += char;
  }

  
  return out.replace(/,(\s*[}\]])/g, "$1");
}

export function parseJsonc(raw: string): unknown {
  return JSON.parse(stripJsonComments(raw)) as unknown;
}

export interface JsonReadResult<T> {
  data: T | null;
   
  value: T | null;
  raw: string | null;
  error: string | null;
}

export async function readJsonFile<T = unknown>(
  path: string,
): Promise<JsonReadResult<T>> {
  const raw = await readTextFile(path, MAX_CONFIG_BYTES);
  if (raw === null) return { data: null, value: null, raw: null, error: null };
  try {
    const parsed = parseJsonc(raw) as T;
    return { data: parsed, value: parsed, raw, error: null };
  } catch (error) {
    return { data: null, value: null, raw, error: describeError(error) };
  }
}

export async function writeJsonFile(path: string, data: unknown): Promise<void> {
  await ensureDir(dirname(path));
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export async function listDirectories(path: string): Promise<string[]> {
  try {
    const entries = await readdir(path, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

export async function listFiles(
  path: string,
  extension?: string,
): Promise<string[]> {
  try {
    const entries = await readdir(path, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .filter((name) => !extension || name.toLowerCase().endsWith(extension))
      .sort();
  } catch {
    return [];
  }
}

 
export async function listFilesRecursive(
  root: string,
  extension?: string,
  maxDepth = 3,
): Promise<string[]> {
  const found: string[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > maxDepth) return;
    let entries: Array<{
      name: string;
      isDirectory: () => boolean;
      isFile: () => boolean;
    }> = [];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of sorted) {
      if (entry.name.startsWith(".")) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full, depth + 1);
      } else if (entry.isFile()) {
        if (!extension || entry.name.toLowerCase().endsWith(extension)) {
          found.push(full);
        }
      }
    }
  };
  await walk(root, 1);
  return found;
}

export async function copyDirectory(from: string, to: string): Promise<void> {
  await ensureDir(dirname(to));
  await cp(from, to, { recursive: true, force: true });
}

export async function removeDirectory(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true });
}

export interface ProcessResult {
  ok: boolean;
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  error?: string;
}

 
export function runProcess(
  command: string,
  args: string[],
  options: { cwd?: string; timeoutMs?: number; env?: Record<string, string> } = {},
): Promise<ProcessResult> {
  return new Promise((resolvePromise) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, {
        cwd: options.cwd,
        env: options.env ?? (process.env as Record<string, string>),
        windowsHide: true,
      });
    } catch (error) {
      resolvePromise({
        ok: false,
        code: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        error: describeError(error),
      });
      return;
    }

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = options.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          child.kill("SIGKILL");
        }, options.timeoutMs)
      : null;

    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      if (timer) clearTimeout(timer);
      resolvePromise({
        ok: false,
        code: null,
        stdout,
        stderr,
        timedOut,
        error: describeError(error),
      });
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolvePromise({ ok: code === 0 && !timedOut, code, stdout, stderr, timedOut });
    });
  });
}
