




















import type {
  PluginDiagnostic,
  PluginHook,
  PluginHookAction,
  PluginHookEvent,
  PluginManifest,
} from "./types";
import { PLUGIN_HOOK_EVENTS } from "./types";
import { diagnostic, expandInPlugin } from "./paths";
import { isFile, readJsonFile } from "./fsutil";
import { resolveComponentPaths } from "./manifest";

export interface HookDiscovery {
  hooks: PluginHook[];
  diagnostics: PluginDiagnostic[];
}

function isHookEvent(value: string): value is PluginHookEvent {
  return (PLUGIN_HOOK_EVENTS as readonly string[]).includes(value);
}

function parseActions(
  raw: unknown,
  pluginRoot: string,
  sourcePath: string,
  event: string,
  diagnostics: PluginDiagnostic[],
): PluginHookAction[] {
  const list = Array.isArray(raw) ? raw : [raw];
  const actions: PluginHookAction[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const type = typeof record.type === "string" ? record.type : "command";
    if (type !== "command") {
      diagnostics.push(
        diagnostic("warning", `${event}: hook type "${type}" is not supported.`, sourcePath),
      );
      continue;
    }
    const command = typeof record.command === "string" ? record.command.trim() : "";
    if (command === "") {
      diagnostics.push(
        diagnostic("error", `${event}: a hook is missing its command.`, sourcePath),
      );
      continue;
    }
    
    actions.push({
      type: "command",
      command: expandInPlugin(command, pluginRoot),
      timeout: typeof record.timeout === "number" ? record.timeout : undefined,
    });
  }
  return actions;
}

 
export function parseHooksConfig(
  raw: unknown,
  pluginName: string,
  pluginRoot: string,
  sourcePath: string,
): HookDiscovery {
  const diagnostics: PluginDiagnostic[] = [];
  const hooks: PluginHook[] = [];

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    diagnostics.push(diagnostic("error", "A hooks file must contain a JSON object.", sourcePath));
    return { hooks, diagnostics };
  }

  const record = raw as Record<string, unknown>;
  const container =
    record.hooks && typeof record.hooks === "object" && !Array.isArray(record.hooks)
      ? (record.hooks as Record<string, unknown>)
      : record;

  for (const [event, value] of Object.entries(container)) {
    if (!isHookEvent(event)) {
      diagnostics.push(
        diagnostic(
          "warning",
          `Unknown hook event "${event}". Valid events: ${PLUGIN_HOOK_EVENTS.join(", ")}.`,
          sourcePath,
        ),
      );
      continue;
    }

    const groups = Array.isArray(value) ? value : [value];
    for (const group of groups) {
      if (!group || typeof group !== "object") continue;
      const groupRecord = group as Record<string, unknown>;
      const matcher =
        typeof groupRecord.matcher === "string" && groupRecord.matcher.trim() !== ""
          ? groupRecord.matcher.trim()
          : undefined;
      
      const actions = parseActions(
        groupRecord.hooks ?? groupRecord.actions ?? groupRecord,
        pluginRoot,
        sourcePath,
        event,
        diagnostics,
      );
      if (actions.length === 0) continue;
      hooks.push({ pluginName, event, matcher, hooks: actions, sourcePath, pluginRoot });
    }
  }

  return { hooks, diagnostics };
}





export async function discoverHooks(
  root: string,
  manifest: PluginManifest | null,
  pluginName: string,
): Promise<HookDiscovery> {
  const inline = (manifest as unknown as Record<string, unknown> | null)?.hooks;
  if (inline && typeof inline === "object" && !Array.isArray(inline)) {
    return parseHooksConfig(inline, pluginName, root, `${root} (plugin.json)`);
  }

  const resolved = resolveComponentPaths(root, manifest, "hooks");
  const diagnostics = [...resolved.diagnostics];
  const hooks: PluginHook[] = [];

  for (const path of resolved.paths) {
    if (!(await isFile(path))) continue;
    const read = await readJsonFile(path);
    if (read.error) {
      diagnostics.push(diagnostic("error", `hooks file is not valid JSON: ${read.error}`, path));
      continue;
    }
    const parsed = parseHooksConfig(read.data, pluginName, root, path);
    hooks.push(...parsed.hooks);
    diagnostics.push(...parsed.diagnostics);
  }

  return { hooks, diagnostics };
}





export function matchesHookMatcher(matcher: string | undefined, subject: string): boolean {
  if (!matcher || matcher === "*") return true;
  if (subject === "") return false;
  try {
    if (new RegExp(`^(?:${matcher})$`).test(subject)) return true;
    if (new RegExp(matcher).test(subject)) return true;
  } catch {
    
  }
  return subject.toLowerCase().includes(matcher.toLowerCase());
}

 
export function selectHooks(
  hooks: PluginHook[],
  event: PluginHookEvent,
  matcherValue?: string,
): PluginHook[] {
  return hooks.filter((hook) => {
    if (hook.event !== event) return false;
    if (!hook.matcher) return true;
    
    if (matcherValue === undefined) return false;
    return matchesHookMatcher(hook.matcher, matcherValue);
  });
}
