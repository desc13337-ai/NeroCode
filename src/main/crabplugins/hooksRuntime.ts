














import { spawn } from "node:child_process";
import type {
  PluginHook,
  PluginHookAction,
  PluginHookEvent,
} from "./types";
import { pluginProcessEnv, withPluginPath } from "./paths";
import { selectHooks } from "./hooks";

export const DEFAULT_HOOK_TIMEOUT_SECONDS = 60;
export const MAX_HOOK_TIMEOUT_MS = 600_000;
export const MAX_HOOK_OUTPUT_CHARS = 40_000;

 
export interface HookPayload {
  hook_event_name: PluginHookEvent;
  session_id?: string;
  transcript_path?: string;
  cwd?: string;
  tool_name?: string;
  tool_input?: unknown;
  tool_response?: unknown;
  prompt?: string;
  message?: string;
  stop_hook_active?: boolean;
  trigger?: string;
  source?: string;
  reason?: string;
  [key: string]: unknown;
}

 
export interface HookControlOutput {
  continue?: boolean;
  stopReason?: string;
  suppressOutput?: boolean;
  systemMessage?: string;
  decision?: "approve" | "block";
  reason?: string;
  hookSpecificOutput?: {
    hookEventName?: string;
    permissionDecision?: "allow" | "deny" | "ask";
    permissionDecisionReason?: string;
    additionalContext?: string;
  };
}

export interface HookRunResult {
  pluginName: string;
  event: PluginHookEvent;
  command: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
   
  blocking: boolean;
  control: HookControlOutput | null;
  error?: string;
}

export interface HookExecutionOptions {
  cwd?: string;
  matcherValue?: string;
  extraPath?: string[];
  timeoutMs?: number;
  signal?: AbortSignal;
}

 
function shellFor(command: string): { file: string; args: string[] } {
  if (process.platform === "win32") {
    const comspec = process.env.COMSPEC || "cmd.exe";
    return { file: comspec, args: ["/d", "/s", "/c", command] };
  }
  return { file: "/bin/sh", args: ["-c", command] };
}

function clamp(text: string): string {
  return text.length > MAX_HOOK_OUTPUT_CHARS
    ? `${text.slice(0, MAX_HOOK_OUTPUT_CHARS)}\n… output truncated`
    : text;
}

function parseControl(stdout: string): HookControlOutput | null {
  const trimmed = stdout.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" ? (parsed as HookControlOutput) : null;
  } catch {
    return null;
  }
}

function isBlocking(exitCode: number | null, control: HookControlOutput | null): boolean {
  if (exitCode === 2) return true;
  if (control?.decision === "block") return true;
  if (control?.hookSpecificOutput?.permissionDecision === "deny") return true;
  if (control?.continue === false) return true;
  return false;
}

 
export async function runHookAction(
  hook: PluginHook,
  action: PluginHookAction,
  payload: HookPayload,
  options: HookExecutionOptions = {},
): Promise<HookRunResult> {
  const started = Date.now();
  const seconds = action.timeout ?? DEFAULT_HOOK_TIMEOUT_SECONDS;
  const timeoutMs = Math.min(
    options.timeoutMs ?? Math.max(1, seconds) * 1000,
    MAX_HOOK_TIMEOUT_MS,
  );
  const { file, args } = shellFor(action.command);

  return new Promise<HookRunResult>((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    const finish = (exitCode: number | null, error?: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const control = parseControl(stdout);
      resolve({
        pluginName: hook.pluginName,
        event: hook.event,
        command: action.command,
        exitCode,
        stdout: clamp(stdout),
        stderr: clamp(stderr),
        durationMs: Date.now() - started,
        timedOut,
        blocking: isBlocking(exitCode, control),
        control,
        error,
      });
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(file, args, {
        cwd: options.cwd,
        env: withPluginPath(pluginProcessEnv(hook.pluginRoot), options.extraPath ?? []),
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (error) {
      finish(null, error instanceof Error ? error.message : String(error));
      return;
    }

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
      finish(null, `Hook timed out after ${Math.round(timeoutMs / 1000)}s.`);
    }, timeoutMs);

    options.signal?.addEventListener(
      "abort",
      () => {
        child.kill("SIGKILL");
        finish(null, "Hook was cancelled.");
      },
      { once: true },
    );

    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < MAX_HOOK_OUTPUT_CHARS * 2) stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < MAX_HOOK_OUTPUT_CHARS * 2) stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => finish(null, error.message));
    child.on("close", (code) => finish(code));

    try {
      child.stdin?.end(`${JSON.stringify(payload)}\n`);
    } catch {
      
    }
  });
}






export async function runMatchingHooks(
  hooks: PluginHook[],
  event: PluginHookEvent,
  payload: HookPayload,
  options: HookExecutionOptions = {},
): Promise<HookRunResult[]> {
  const selected = selectHooks(hooks, event, options.matcherValue);
  if (selected.length === 0) return [];

  const byPlugin = new Map<string, PluginHook[]>();
  for (const hook of selected) {
    const list = byPlugin.get(hook.pluginName);
    if (list) list.push(hook);
    else byPlugin.set(hook.pluginName, [hook]);
  }

  const batches = await Promise.all(
    [...byPlugin.values()].map(async (group) => {
      const results: HookRunResult[] = [];
      for (const hook of group) {
        for (const action of hook.hooks) {
          results.push(await runHookAction(hook, action, payload, options));
        }
      }
      return results;
    }),
  );

  return batches.flat();
}

export interface HookDecision {
   
  allowed: boolean;
   
  permission: "allow" | "ask" | "deny";
   
  reasons: string[];
   
  additionalContext: string[];
   
  systemMessages: string[];
   
  stop: boolean;
  stopReason?: string;
  suppressOutput: boolean;
  results: HookRunResult[];
}

const PERMISSION_RANK: Record<HookDecision["permission"], number> = {
  allow: 0,
  ask: 1,
  deny: 2,
};

 
export function aggregateHookResults(results: HookRunResult[]): HookDecision {
  const decision: HookDecision = {
    allowed: true,
    permission: "allow",
    reasons: [],
    additionalContext: [],
    systemMessages: [],
    stop: false,
    suppressOutput: false,
    results,
  };

  for (const result of results) {
    const control = result.control;
    const permission = control?.hookSpecificOutput?.permissionDecision;
    if (permission && PERMISSION_RANK[permission] > PERMISSION_RANK[decision.permission]) {
      decision.permission = permission;
    }

    if (result.blocking) {
      decision.allowed = false;
      if (decision.permission !== "deny") decision.permission = "deny";
      const reason =
        control?.reason ??
        control?.hookSpecificOutput?.permissionDecisionReason ??
        result.stderr.trim() ??
        "";
      decision.reasons.push(
        reason !== ""
          ? `${result.pluginName}: ${reason}`
          : `${result.pluginName}: blocked by a hook.`,
      );
    } else if (result.error) {
      decision.systemMessages.push(`${result.pluginName}: ${result.error}`);
    }

    if (control?.continue === false) {
      decision.stop = true;
      decision.stopReason = control.stopReason ?? decision.stopReason;
    }
    if (control?.suppressOutput === true) decision.suppressOutput = true;
    if (control?.systemMessage) decision.systemMessages.push(control.systemMessage);
    const context = control?.hookSpecificOutput?.additionalContext;
    if (context) decision.additionalContext.push(context);
  }

  return decision;
}
