








import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import type { MarketplaceKind } from "./types";

export const DEFAULT_GIT_TIMEOUT_MS = 120_000;
const MAX_GIT_OUTPUT_CHARS = 200_000;

 
const GITHUB_HOST = "github.com";
const GITHUB_CODELOAD_HOST = "codeload.github.com";
const GITHUB_RAW_HOST = "raw.githubusercontent.com";
const HTTPS = "https";

export interface GitResult {
  ok: boolean;
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  error?: string;
}

 
export async function runGit(
  args: string[],
  options: { cwd?: string; timeoutMs?: number } = {},
): Promise<GitResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_GIT_TIMEOUT_MS;

  return await new Promise<GitResult>((resolvePromise) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const child = spawn("git", args, {
      cwd: options.cwd,
      windowsHide: true,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
        GIT_ASKPASS: process.env.GIT_ASKPASS ?? "echo",
        GCM_INTERACTIVE: "never",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    const finish = (result: Partial<GitResult>): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise({
        ok: false,
        code: null,
        stdout: stdout.slice(0, MAX_GIT_OUTPUT_CHARS),
        stderr: stderr.slice(0, MAX_GIT_OUTPUT_CHARS),
        timedOut,
        ...result,
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
      finish({
        error: `git ${args[0] ?? ""} timed out after ${Math.round(timeoutMs / 1000)}s.`,
      });
    }, timeoutMs);

    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < MAX_GIT_OUTPUT_CHARS) stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < MAX_GIT_OUTPUT_CHARS) stderr += chunk.toString();
    });

    child.on("error", (error: Error) => {
      finish({
        error:
          (error as NodeJS.ErrnoException).code === "ENOENT"
            ? "git was not found on PATH. Install git to use repository sources."
            : error.message,
      });
    });

    child.on("close", (code) => {
      finish({ ok: code === 0, code });
    });
  });
}

let gitAvailable: boolean | null = null;

 
export async function isGitAvailable(): Promise<boolean> {
  if (gitAvailable !== null) return gitAvailable;
  const result = await runGit(["--version"], { timeoutMs: 10_000 });
  gitAvailable = result.ok;
  return gitAvailable;
}

 
export async function cloneRepository(
  url: string,
  destination: string,
  ref?: string,
): Promise<GitResult> {
  const args = ["clone", "--depth", "1", "--single-branch"];
  if (ref) args.push("--branch", ref);
  args.push("--", url, destination);

  const cloned = await runGit(args);
  if (cloned.ok || !ref) return cloned;

  
  const full = await runGit(["clone", "--", url, destination]);
  if (!full.ok) return cloned;
  const checkout = await runGit(["checkout", ref], { cwd: destination });
  return checkout.ok ? checkout : full;
}

 
export async function updateRepository(directory: string): Promise<GitResult> {
  const fetched = await runGit(["fetch", "--depth", "1", "origin"], {
    cwd: directory,
  });
  if (!fetched.ok) return fetched;

  const branch = await runGit(["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: directory,
  });
  const target = branch.ok ? branch.stdout.trim() : "";
  const reference = target && target !== "HEAD" ? `origin/${target}` : "FETCH_HEAD";

  return await runGit(["reset", "--hard", reference], { cwd: directory });
}

 
export async function headCommit(directory: string): Promise<string | null> {
  const result = await runGit(["rev-parse", "HEAD"], { cwd: directory });
  return result.ok ? result.stdout.trim() : null;
}

 
export async function remoteUrl(directory: string): Promise<string | null> {
  const result = await runGit(["config", "--get", "remote.origin.url"], {
    cwd: directory,
  });
  return result.ok ? result.stdout.trim() || null : null;
}

export interface ParsedSourceSpec {
  kind: MarketplaceKind;
   
  url?: string;
   
  repo?: string;
   
  ref?: string;
   
  path?: string;
   
  subpath?: string;
}

const GITHUB_SHORTHAND = /^([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:@([\w./-]+))?$/;

 
const GITHUB_WEB_URL = new RegExp(
  `^https?://(?:www\\.)?${GITHUB_HOST.replace(/\./g, "\\.")}/([\\w.-]+)/([\\w.-]+?)(?:\\.git)?(?:/tree/([\\w.-]+)(?:/(.*))?)?/?$`,
  "i",
);

 
export function githubCloneUrl(repo: string): string {
  return `${HTTPS}://${GITHUB_HOST}/${repo}.git`;
}

 
export function githubArchiveUrl(repo: string, ref = "HEAD"): string {
  return `${HTTPS}://${GITHUB_CODELOAD_HOST}/${repo}/zip/${ref}`;
}

 
export function githubRawUrl(repo: string, path: string, ref = "HEAD"): string {
  return `${HTTPS}://${GITHUB_RAW_HOST}/${repo}/${ref}/${path.replace(/^\//, "")}`;
}

 
export function expandHome(input: string): string {
  if (input === "~") return homedir();
  if (input.startsWith("~/") || input.startsWith("~\\")) {
    return join(homedir(), input.slice(2));
  }
  return input;
}











export function parseSourceSpec(
  spec: string,
  baseDir?: string,
): ParsedSourceSpec | null {
  const trimmed = spec.trim();
  if (trimmed === "") return null;

  if (trimmed.startsWith("git@") || trimmed.startsWith("ssh://")) {
    return { kind: "git", url: trimmed };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    const withoutQuery = trimmed.split(/[?#]/)[0];
    if (/\.zip$/i.test(withoutQuery)) return { kind: "url", url: trimmed };
    if (/\.git$/i.test(withoutQuery)) return { kind: "git", url: trimmed };

    const github = GITHUB_WEB_URL.exec(withoutQuery);
    if (github) {
      const repo = `${github[1]}/${github[2]}`;
      return {
        kind: "github",
        repo,
        url: githubCloneUrl(repo),
        ref: github[3],
        subpath: github[4],
      };
    }
    return { kind: "git", url: trimmed };
  }

  if (
    trimmed.startsWith(".") ||
    trimmed.startsWith("~") ||
    isAbsolute(trimmed) ||
    /^[A-Za-z]:[\\/]/.test(trimmed)
  ) {
    const expanded = expandHome(trimmed);
    return {
      kind: "local",
      path: isAbsolute(expanded)
        ? resolve(expanded)
        : resolve(baseDir ?? process.cwd(), expanded),
    };
  }

  const shorthand = GITHUB_SHORTHAND.exec(trimmed);
  if (shorthand) {
    const repo = `${shorthand[1]}/${shorthand[2]}`;
    return {
      kind: "github",
      repo,
      url: githubCloneUrl(repo),
      ref: shorthand[3],
    };
  }

  return null;
}
