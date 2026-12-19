import { app } from "electron";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

function home(id: string) {
  if (!/^chatgpt-[a-f0-9-]{36}$/.test(id)) throw Error("Invalid Codex profile");
  return join(app.getPath("userData"), "codex-accounts", id);
}

function executable() {
  if (process.platform !== "win32") return "codex";
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  const root = join(app.getPath("appData"), "npm", "node_modules", "@openai");
  const vendor = join(
    "vendor",
    (arch === "x64" ? "x86_64" : "aarch64") + "-pc-windows-msvc",
  );
  for (const dir of [
    join(root, "codex", "node_modules", "@openai", "codex-win32-" + arch),
    join(root, "codex-win32-" + arch),
    join(root, "codex"),
  ]) {
    for (const sub of ["bin", "codex"]) {
      const file = join(dir, vendor, sub, "codex.exe");
      if (existsSync(file)) return file;
    }
  }
  throw Error("Установите Codex CLI через npm install -g @openai/codex");
}

function run(
  id: string,
  args: string[],
  options: {
    cwd?: string;
    input?: string;
    signal?: AbortSignal;
    line?: (value: string) => void;
  } = {},
) {
  const dir = home(id);
  const env = { ...process.env, CODEX_HOME: dir } as NodeJS.ProcessEnv;
  for (const key of Object.keys(env))
    if (/^(OPENAI_|CODEX_(?!HOME$))/i.test(key)) delete env[key];
  return new Promise<string>((resolve, reject) => {
    const child = spawn(
      executable(),
      ["-c", 'cli_auth_credentials_store="file"', ...args],
      {
        env,
        cwd: options.cwd || app.getPath("userData"),
        windowsHide: true,
        signal: options.signal,
        timeout: options.line ? undefined : 300000,
      },
    );
    let output = "";
    child.on("error", reject);
    child.stderr.resume();
    child.stdin.on("error", () => {});
    child.stdin.end(options.input);
    if (options.line)
      createInterface({ input: child.stdout }).on("line", options.line);
    else
      child.stdout.setEncoding("utf8").on("data", (chunk) => (output += chunk));
    child.once("close", (code) =>
      code === 0
        ? resolve(output)
        : reject(
            Error(
              "Codex CLI: операция не завершена. Проверьте вход в ChatGPT и доступность модели.",
            ),
          ),
    );
  });
}

let connecting = false;
export async function connectAccount() {
  if (connecting) throw Error("Завершите предыдущий вход в браузере");
  connecting = true;
  const id = "chatgpt-" + randomUUID();
  try {
    mkdirSync(home(id), { recursive: true, mode: 0o700 });
    await run(id, ["login"]);
    await run(id, ["login", "status"]);
    const catalog = JSON.parse(await run(id, ["debug", "models"])).models as {
      slug: string;
      display_name: string;
      visibility: string;
    }[];
    const models = catalog
      .filter((m) => m.visibility === "list" && m.slug)
      .map((m) => ({ id: m.slug, label: m.display_name || m.slug }));
    if (!models.length)
      throw Error("Codex не вернул модели. Обновите Codex CLI.");
    return { id, models };
  } catch (error) {
    rmSync(home(id), { recursive: true, force: true });
    throw error;
  } finally {
    connecting = false;
  }
}

export async function checkAccount(id: string) {
  try {
    await run(id, ["login", "status"]);
    return { ok: true };
  } catch {
    return { ok: false, error: "Повторно подключите ChatGPT через браузер" };
  }
}

export async function disconnectAccount(id: string) {
  if (!existsSync(home(id))) return;
  await run(id, ["logout"]);
  rmSync(home(id), { recursive: true, force: true });
}

export async function chatWithAccount(
  id: string,
  model: string,
  input: string,
  cwd: string | null,
  write: boolean,
  web: boolean,
  signal: AbortSignal,
  chunk: (text: string) => void,
  tool: (event: Record<string, unknown>) => void,
  quiet: boolean,
  probe=false,
) {
  const workspace = cwd || join(app.getPath("userData"), "empty-workspace");
  if (!cwd) mkdirSync(workspace, { recursive: true });
  const args = [
    "exec",
    "--json",
    "--ephemeral",
    "--skip-git-repo-check",
    "--ignore-user-config",
    ...(probe?["--ignore-rules","-c","features.shell_tool=false"]:[]),
    "--sandbox",
    cwd && write ? "workspace-write" : "read-only",
    "-c",
    web ? 'web_search="live"' : 'web_search="disabled"',
    "-m",
    model,
    "-",
  ];
  let pending = "";
  let planVersion = 0;
  let failed = false;
  const prefix = randomUUID();
  function flushComment() {
    if (!pending) return;
    if (!quiet) {
      chunk(pending + "\n\n");
      tool({
        id: randomUUID(),
        name: "turn_boundary",
        status: "done",
        input: {},
      });
    }
    pending = "";
  }
  let failure = "",
    sent = false;
  try {
    await run(id, args, {
      input,
      cwd: workspace,
      signal,
      line(line) {
        let e;
        try {
          e = JSON.parse(line);
        } catch {
          return;
        }
        if (
          e.type === "item.completed" &&
          e.item?.type === "agent_message" &&
          e.item.text
        ) {
          flushComment();
          if(probe)chunk(e.item.text);
          else pending = e.item.text;
          sent = true;
        }
        const item = e.item;
        if (
          item?.type === "todo_list" &&
          Array.isArray(item.items) &&
          item.items.length
        ) {
          flushComment();
          const active = item.items.findIndex(
            (t: { completed: boolean }) => !t.completed,
          );
          const tasks = item.items.map(
            (t: { text: string; completed: boolean }, i: number) => ({
              id: String(i + 1),
              label: t.text,
              status: t.completed
                ? "completed"
                : i === active
                  ? "in_progress"
                  : "pending",
            }),
          );
          const event = {
            id: prefix + "-plan-" + planVersion++,
            name: "update_plan",
            input: { tasks },
          };
          tool({ ...event, status: "running" });
          tool({ ...event, status: "done" });
        }
        if (
          item?.type === "command_execution" &&
          ["item.started", "item.completed"].includes(e.type)
        ) {
          flushComment();
          tool({
            id: prefix + item.id,
            name: "run_command",
            input: { command: item.command },
            status: e.type === "item.started" ? "running" : "done",
            result: item.aggregated_output?.slice(-4000),
          });
        }
        if (e.type === "turn.failed") {
          failed = true;
        }
        if (e.type === "turn.failed") failure = e.error?.message;
        if (e.type === "error") failure = e.message;
      },
    });
  } catch (error) {
    throw failure ? Error(failure) : error;
  }
  if (pending) chunk(pending);
  if (failed || !sent) throw Error(failure || "Codex не вернул ответ");
}
