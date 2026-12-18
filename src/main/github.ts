import { ipcMain, safeStorage, type IpcMain } from "electron";
import { handleIpc } from "./ipcHelper";
import { app } from "electron";
import Store from "electron-store";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";

interface GithubState {
  tokenEnc?: string;
  login?: string;
  avatarUrl?: string;
}
const store = new Store<{ github: GithubState }>({
  name: "sreda-github",
  defaults: { github: {} },
});
let cached: GithubState = { ...store.get("github") };
const MAX_GIT_OUTPUT = 2_000_000;
const GIT_TIMEOUT_MS = 120_000;

function persist(): void {
  store.set("github", cached);
}
function encrypt(plain: string): string {
  if (!plain) return "";
  if (!safeStorage.isEncryptionAvailable()) return `plain:${plain}`;
  return `enc:${safeStorage.encryptString(plain).toString("base64")}`;
}
function decrypt(value?: string): string {
  if (!value) return "";
  if (value.startsWith("plain:")) return value.slice(6);
  if (value.startsWith("enc:")) {
    try {
      return safeStorage.decryptString(Buffer.from(value.slice(4), "base64"));
    } catch {
      return "";
    }
  }
  return value;
}
function token(): string {
  return decrypt(cached.tokenEnc);
}
function authHeaderArgs(): string[] {
  const value = token();
  if (!value) return [];
  const basic = Buffer.from(`x-access-token:${value}`).toString("base64");
  return [
    "-c",
    `http.https://github.com/.extraheader=AUTHORIZATION: basic ${basic}`,
  ];
}
interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}
function runGit(args: string[], cwd?: string): Promise<GitResult> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (value: GitResult): void => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(value);
      }
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn("git", args, {
        cwd,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
        shell: false,
        windowsHide: true,
      });
    } catch (error) {
      resolve({
        code: 1,
        stdout: "",
        stderr: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    const append = (current: string, value: unknown): string =>
      `${current}${String(value)}`.slice(-MAX_GIT_OUTPUT);
    child.stdout?.on("data", (data) => {
      stdout = append(stdout, data);
    });
    child.stderr?.on("data", (data) => {
      stderr = append(stderr, data);
    });
    child.once("error", (error) =>
      finish({ code: 1, stdout, stderr: stderr || error.message }),
    );
    child.once("close", (code) => finish({ code: code ?? 1, stdout, stderr }));
    const timer = setTimeout(() => {
      child.kill();
      finish({
        code: 124,
        stdout,
        stderr: `${stderr}\nGit operation timed out.`,
      });
    }, GIT_TIMEOUT_MS);
  });
}
function reposRoot(): string {
  return join(app.getPath("userData"), "repos");
}
async function ghRequest(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<{ ok: boolean; status: number; data: unknown }> {
  if (!token())
    return {
      ok: false,
      status: 401,
      data: { message: "GitHub is not connected" },
    };
  const response = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token()}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "CrabCode",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    ok: response.ok,
    status: response.status,
    data: await response.json().catch(() => null),
  };
}
function apiError(status: number, data: unknown): string {
  const message =
    data && typeof data === "object" && "message" in data
      ? String((data as { message?: unknown }).message ?? "")
      : "";
  return message || `GitHub error ${status}`;
}
function validRepo(value: string): boolean {
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value);
}
function validBranch(value: string): boolean {
  return (
    /^(?!-)(?!.*(?:\.\.|@\{|\/\/))[A-Za-z0-9._/-]+$/.test(value) &&
    !value.endsWith("/")
  );
}
function isRepoPath(path: string): boolean {
  return Boolean(path && existsSync(join(path, ".git")));
}

export interface GithubRepo {
  fullName: string;
  name: string;
  owner: string;
  cloneUrl: string;
  private: boolean;
  description: string | null;
  updatedAt: string;
}
export function getGithubAuth(): { connected: boolean; login: string | null } {
  return { connected: Boolean(cached.tokenEnc), login: cached.login ?? null };
}
export async function connectGithub(
  pat: string,
): Promise<{ ok: boolean; login?: string | null; error?: string }> {
  const clean = (pat ?? "").trim();
  if (!clean) return { ok: false, error: "Token is empty" };
  const response = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${clean}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "CrabCode",
    },
  });
  if (!response.ok)
    return {
      ok: false,
      error:
        response.status === 401
          ? "Invalid token"
          : `GitHub error ${response.status}`,
    };
  const user = (await response.json()) as {
    login?: string;
    avatar_url?: string;
  };
  cached = {
    tokenEnc: encrypt(clean),
    login: user.login,
    avatarUrl: user.avatar_url,
  };
  persist();
  return { ok: true, login: user.login ?? null };
}
export async function listGithubRepositories(): Promise<{
  ok: boolean;
  repos: GithubRepo[];
  error?: string;
}> {
  const { ok, status, data } = await ghRequest(
    "/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member",
  );
  if (!ok || !Array.isArray(data))
    return { ok: false, error: apiError(status, data), repos: [] };
  return {
    ok: true,
    repos: (data as Array<Record<string, unknown>>).map((row) => ({
      fullName: String(row.full_name),
      name: String(row.name),
      owner: String((row.owner as { login?: string })?.login ?? ""),
      cloneUrl: String(row.clone_url),
      private: Boolean(row.private),
      description: (row.description as string) ?? null,
      updatedAt: String(row.updated_at ?? ""),
    })),
  };
}
export async function cloneGithubRepository(payload: {
  fullName: string;
  cloneUrl?: string;
}): Promise<{ ok: boolean; path?: string; name?: string; error?: string }> {
  if (!cached.tokenEnc) return { ok: false, error: "GitHub is not connected" };
  if (!validRepo(payload.fullName))
    return { ok: false, error: "Repository must be owner/name." };
  const cloneUrl =
    payload.cloneUrl?.trim() || `https://github.com/${payload.fullName}.git`;
  if (
    !/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?$/i.test(
      cloneUrl,
    )
  )
    return {
      ok: false,
      error: "Only HTTPS github.com clone URLs are accepted.",
    };
  await mkdir(reposRoot(), { recursive: true });
  const dest = join(reposRoot(), payload.fullName.replace(/[\\/]/g, "__"));
  if (isRepoPath(dest)) return { ok: true, path: dest, name: payload.fullName };
  const result = await runGit([
    ...authHeaderArgs(),
    "clone",
    "--",
    cloneUrl,
    dest,
  ]);
  return result.code === 0
    ? { ok: true, path: dest, name: payload.fullName }
    : { ok: false, error: result.stderr.trim() || "Clone failed" };
}
export async function getGithubRepositoryStatus(
  path: string,
): Promise<Record<string, unknown>> {
  if (!isRepoPath(path)) return { isRepo: false };
  const [branch, status, ahead, behind, upstream] = await Promise.all([
    runGit(["rev-parse", "--abbrev-ref", "HEAD"], path),
    runGit(["status", "--porcelain"], path),
    runGit(["rev-list", "--count", "@{u}..HEAD"], path),
    runGit(["rev-list", "--count", "HEAD..@{u}"], path),
    runGit(["rev-parse", "--abbrev-ref", "@{u}"], path),
  ]);
  return {
    isRepo: true,
    branch: branch.stdout.trim() || "HEAD",
    changed: status.stdout.split("\n").filter(Boolean).length,
    files: status.stdout.split("\n").filter(Boolean).slice(0, 100),
    ahead: Number.parseInt(ahead.stdout, 10) || 0,
    behind: Number.parseInt(behind.stdout, 10) || 0,
    hasUpstream: upstream.code === 0,
  };
}
export async function pullGithubRepository(
  path: string,
): Promise<{ ok: boolean; output?: string; error?: string }> {
  if (!isRepoPath(path)) return { ok: false, error: "Not a git repo" };
  const result = await runGit(
    [...authHeaderArgs(), "pull", "--no-rebase"],
    path,
  );
  return result.code === 0
    ? { ok: true, output: result.stdout.trim() }
    : {
        ok: false,
        error: result.stderr.trim() || result.stdout.trim() || "Pull failed",
      };
}
export async function listGithubBranches(path: string): Promise<{
  ok: boolean;
  current?: string;
  branches?: string[];
  error?: string;
}> {
  if (!isRepoPath(path)) return { ok: false, error: "Not a git repo" };
  const [current, branches] = await Promise.all([
    runGit(["branch", "--show-current"], path),
    runGit(["branch", "--format=%(refname:short)"], path),
  ]);
  if (branches.code !== 0)
    return {
      ok: false,
      error: branches.stderr.trim() || "Could not list branches",
    };
  return {
    ok: true,
    current: current.stdout.trim(),
    branches: branches.stdout
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean),
  };
}
export async function checkoutGithubBranch(
  path: string,
  branch: string,
  create = false,
): Promise<{ ok: boolean; error?: string }> {
  if (!isRepoPath(path)) return { ok: false, error: "Not a git repo" };
  if (!validBranch(branch)) return { ok: false, error: "Invalid branch name" };
  const result = await runGit(
    create ? ["switch", "-c", branch] : ["switch", branch],
    path,
  );
  return result.code === 0
    ? { ok: true }
    : { ok: false, error: result.stderr.trim() || "Could not switch branch" };
}
export async function listGithubIssues(
  repo: string,
  state = "open",
): Promise<unknown> {
  if (!validRepo(repo))
    return { ok: false, error: "Repository must be owner/name." };
  const result = await ghRequest(
    `/repos/${repo}/issues?state=${encodeURIComponent(state)}&per_page=100`,
  );
  return result.ok
    ? {
        ok: true,
        issues: (result.data as Array<Record<string, unknown>>)
          .filter((row) => !row.pull_request)
          .map((row) => ({
            number: row.number,
            title: row.title,
            state: row.state,
            url: row.html_url,
          })),
      }
    : { ok: false, error: apiError(result.status, result.data) };
}
export async function createGithubIssue(
  repo: string,
  title: string,
  body = "",
): Promise<unknown> {
  if (!validRepo(repo) || !title.trim())
    return { ok: false, error: "Repository and title are required." };
  const result = await ghRequest(`/repos/${repo}/issues`, "POST", {
    title: title.trim(),
    body,
  });
  return result.ok
    ? { ok: true, issue: result.data }
    : { ok: false, error: apiError(result.status, result.data) };
}
export async function listGithubPullRequests(
  repo: string,
  state = "open",
): Promise<unknown> {
  if (!validRepo(repo))
    return { ok: false, error: "Repository must be owner/name." };
  const result = await ghRequest(
    `/repos/${repo}/pulls?state=${encodeURIComponent(state)}&per_page=100`,
  );
  return result.ok
    ? {
        ok: true,
        pullRequests: (result.data as Array<Record<string, unknown>>).map(
          (row) => ({
            number: row.number,
            title: row.title,
            state: row.state,
            draft: row.draft,
            url: row.html_url,
            head: row.head,
            base: row.base,
          }),
        ),
      }
    : { ok: false, error: apiError(result.status, result.data) };
}
export async function createGithubPullRequest(
  repo: string,
  title: string,
  head: string,
  base: string,
  body = "",
): Promise<unknown> {
  if (
    !validRepo(repo) ||
    !title.trim() ||
    !validBranch(head) ||
    !validBranch(base)
  )
    return {
      ok: false,
      error: "Valid repository, title, head and base are required.",
    };
  const result = await ghRequest(`/repos/${repo}/pulls`, "POST", {
    title: title.trim(),
    head,
    base,
    body,
  });
  return result.ok
    ? { ok: true, pullRequest: result.data }
    : { ok: false, error: apiError(result.status, result.data) };
}
export async function commitAndPush(payload: {
  path: string;
  message: string;
  paths?: string[];
}): Promise<{ ok: boolean; error?: string; committed?: boolean }> {
  const { path, message, paths } = payload;
  if (!isRepoPath(path)) return { ok: false, error: "Not a git repo" };
  if (!cached.tokenEnc) return { ok: false, error: "GitHub is not connected" };
  const add = paths?.length
    ? await runGit(["add", "--", ...paths], path)
    : await runGit(["add", "-A"], path);
  if (add.code !== 0)
    return { ok: false, error: add.stderr.trim() || "git add failed" };
  const name = cached.login || "CrabCode";
  const email = cached.login
    ? `${cached.login}@users.noreply.github.com`
    : "agent@crabcode.app";
  const args = [
    "-c",
    `user.name=${name}`,
    "-c",
    `user.email=${email}`,
    "commit",
    "-m",
    message || "Update",
  ];
  if (paths?.length) args.push("--", ...paths);
  const commit = await runGit(args, path);
  if (commit.code !== 0)
    return {
      ok: false,
      error: /nothing to commit/i.test(commit.stdout + commit.stderr)
        ? "Nothing to commit"
        : commit.stderr.trim() || "Commit failed",
    };
  let push = await runGit([...authHeaderArgs(), "push"], path);
  if (push.code !== 0) {
    const branch =
      (await runGit(["branch", "--show-current"], path)).stdout.trim() ||
      "main";
    push = await runGit(
      [...authHeaderArgs(), "push", "--set-upstream", "origin", branch],
      path,
    );
  }
  return push.code === 0
    ? { ok: true }
    : {
        ok: false,
        error: push.stderr.trim() || "Push failed",
        committed: true,
      };
}

export function registerGithub(ipcMain_: IpcMain = ipcMain): void {
  void ipcMain_;
  handleIpc("github:get-auth", async () => ({
    connected: Boolean(cached.tokenEnc),
    login: cached.login ?? null,
    avatarUrl: cached.avatarUrl ?? null,
  }));
  handleIpc("github:connect", async (_e, pat: string) => ({
    ...(await connectGithub(pat)),
    avatarUrl: cached.avatarUrl ?? null,
  }));
  handleIpc("github:disconnect", () => {
    cached = {};
    persist();
    return { ok: true };
  });
  handleIpc("github:list-repos", () => listGithubRepositories());
  handleIpc(
    "github:clone",
    (_e, payload: { fullName: string; cloneUrl: string }) =>
      cloneGithubRepository(payload).then((r) =>
        r.ok ? { path: r.path, name: r.name } : { error: r.error },
      ),
  );
  handleIpc("github:status", (_e, path: string) =>
    getGithubRepositoryStatus(path),
  );
  handleIpc("github:pull", (_e, path: string) => pullGithubRepository(path));
  handleIpc(
    "github:commit-push",
    (_e, payload: { path: string; message: string; paths?: string[] }) =>
      commitAndPush(payload),
  );
}
export function repoDisplayName(path: string): string {
  return basename(path).replace(/__/g, "/");
}
export function registerSsh(ipcMain_: IpcMain = ipcMain): void {
  void ipcMain_;
  handleIpc("ssh:clone", async (_e, payload: { url: string }) => {
    const url = (payload?.url ?? "").trim();
    if (!url || !/^(ssh:\/\/|git@|[^@\s]+@[^:\s]+:)/.test(url))
      return { error: "Not an SSH git URL" };
    const tail = url.replace(/\.git$/, "").replace(/^ssh:\/\//, "");
    const fullName =
      (/[:/]([^/:]+\/[^/:]+)$/.exec(tail) ?? /[:/]([^/:]+)$/.exec(tail))?.[1] ??
      tail;
    const dest = join(reposRoot(), `ssh__${fullName.replace(/[\\/]/g, "__")}`);
    await mkdir(reposRoot(), { recursive: true });
    if (isRepoPath(dest)) return { path: dest, name: fullName };
    const result = await runGit([
      "-c",
      "core.sshCommand=ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new",
      "clone",
      "--",
      url,
      dest,
    ]);
    return result.code === 0
      ? { path: dest, name: fullName }
      : { error: result.stderr.trim() || "SSH clone failed" };
  });
}
