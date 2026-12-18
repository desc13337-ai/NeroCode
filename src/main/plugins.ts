import { BrowserWindow, type IpcMain } from "electron";
import { handleIpc } from "./ipcHelper";
import Store from "electron-store";
import { promises as fs, watch, type FSWatcher } from "node:fs";
import { join, basename, resolve, relative, isAbsolute } from "node:path";
import { homedir } from "node:os";
import { spawn } from "node:child_process";
import type {
  MarketplacePlugin,
  PluginManifest,
  PluginState,
} from "../shared/pluginTypes";
import type { ToolDef } from "./agentTools";
import { getGeneralSettings } from "./settings";
import { validateToolArguments } from "./toolValidation";

const GLOBAL_PLUGINS_DIR = join(homedir(), ".crab", "plugins");
const MARKETPLACE_API_URL = "https://crabcode-pl-store.vercel.app/api/plugins";

const ALLOWED_PLUGIN_PERMISSIONS = new Set([
  "agentTools",
  "fs",
  "terminal",
  "network",
  "ui",
]);
const PLUGIN_TOOL_TIMEOUT_MS = 30_000;
const MAX_PLUGIN_OUTPUT_CHARS = 80_000;
const MAX_PLUGIN_FILE_BYTES = 2 * 1024 * 1024;

function safePluginEntry(root: string, entry: string): string | null {
  if (!entry || isAbsolute(entry)) return null;
  const target = resolve(root, entry);
  const rel = relative(resolve(root), target);
  return rel && !rel.startsWith("..") && !isAbsolute(rel) ? target : null;
}

function validateManifest(
  manifest: PluginManifest,
  root: string,
): string | null {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{1,127}$/.test(String(manifest.id ?? "")))
    return "Invalid plugin id.";
  if (!String(manifest.name ?? "").trim() || String(manifest.name).length > 120)
    return "Invalid plugin name.";
  if (!String(manifest.version ?? "").trim())
    return "Plugin version is required.";
  const permissions = manifest.permissions ?? [];
  if (
    permissions.some(
      (permission) => !ALLOWED_PLUGIN_PERMISSIONS.has(permission),
    )
  )
    return "Manifest requests an unknown permission.";
  const tools = manifest.contributes?.agentTools ?? [];
  if (tools.length > 0 && !permissions.includes("agentTools"))
    return "Agent tools require the agentTools permission.";
  const toolNames = new Set<string>();
  for (const tool of tools) {
    if (
      !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(tool.name) ||
      toolNames.has(tool.name)
    )
      return "Invalid or duplicate agent tool name.";
    if (
      !tool.description?.trim() ||
      !tool.parameters ||
      typeof tool.parameters !== "object"
    )
      return `Invalid definition for tool ${tool.name}.`;
    toolNames.add(tool.name);
  }
  if (manifest.main && !safePluginEntry(root, manifest.main))
    return "Plugin main entry escapes its directory.";
  const views = manifest.contributes?.views;
  if (views && !permissions.includes("ui"))
    return "Plugin views require the ui permission.";
  for (const group of Object.values(views ?? {})) {
    for (const view of group ?? [])
      if (view.entry && !safePluginEntry(root, view.entry))
        return "Plugin view entry escapes its directory.";
  }
  return null;
}

async function assertPluginFile(
  pluginRoot: string,
  requested: string,
): Promise<string> {
  const target = isAbsolute(requested)
    ? resolve(requested)
    : resolve(pluginRoot, requested);
  const [realRoot, realTarget] = await Promise.all([
    fs.realpath(pluginRoot),
    fs.realpath(target),
  ]);
  const rel = relative(realRoot, realTarget);
  if (!rel || rel.startsWith("..") || isAbsolute(rel))
    throw new Error("Plugin file is outside its registered directory.");
  return realTarget;
}

function cloneGithubPlugin(repoUrl: string, targetDir: string): Promise<void> {
  if (
    !/^https:\/\/github\.com\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+(?:\.git)?\/?$/i.test(
      repoUrl,
    )
  ) {
    return Promise.reject(
      new Error("Only HTTPS github.com plugin repositories are allowed."),
    );
  }
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      "git",
      ["clone", "--depth", "1", "--", repoUrl, targetDir],
      {
        shell: false,
        windowsHide: true,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
    );
    let output = "";
    child.stdout?.on("data", (chunk) => {
      output = `${output}${chunk}`.slice(-8_000);
    });
    child.stderr?.on("data", (chunk) => {
      output = `${output}${chunk}`.slice(-8_000);
    });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Plugin clone timed out."));
    }, 60_000);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      code === 0
        ? resolvePromise()
        : reject(new Error(output.trim() || `git clone exited with ${code}`));
    });
  });
}

function parseMarketplaceList(value: unknown): string[] {
  if (Array.isArray(value))
    return value
      .map(String)
      .map((item) => item.trim())
      .filter(Boolean);
  if (typeof value !== "string" || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed))
      return parsed
        .map(String)
        .map((item) => item.trim())
        .filter(Boolean);
  } catch {}
  return value
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeMarketplacePlugin(
  value: unknown,
  index: number,
): MarketplacePlugin {
  const row =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const repoUrl = String(
    row.repoUrl ?? row.repourl ?? row.repository ?? "",
  ).trim();
  const source =
    String(row.source ?? "community").toLowerCase() === "crabcode"
      ? "crabcode"
      : "community";
  const icon = String(row.icon ?? row.iconUrl ?? row.iconurl ?? "").trim();
  const createdAt = String(row.createdAt ?? row.created_at ?? "").trim();
  return {
    id: String(row.id ?? "").trim() || repoUrl || `market-plugin-${index}`,
    name: String(row.name ?? "Untitled Plugin"),
    version: String(row.version ?? "1.0.0"),
    author: String(row.author ?? "Community Contributor"),
    description: String(row.description ?? ""),
    source,
    repoUrl,
    stars: Number(row.stars) || 0,
    category: String(row.category ?? "General"),
    downloads: String(row.downloads ?? "0"),
    permissions: parseMarketplaceList(row.permissions),
    suggestions: parseMarketplaceList(
      row.suggestions ?? row.prompts ?? row.tryAsking ?? row.try_asking,
    ).slice(0, 4),
    ...(icon ? { icon } : {}),
    ...(createdAt ? { createdAt } : {}),
  };
}

export async function fetchMarketplacePlugins(): Promise<MarketplacePlugin[]> {
  try {
    const res = await fetch(MARKETPLACE_API_URL);
    if (!res.ok) return [];
    const payload: unknown = await res.json();
    const record =
      payload && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};
    const rows = Array.isArray(payload)
      ? payload
      : Array.isArray(record.plugins)
        ? record.plugins
        : [];
    return rows.map(normalizeMarketplacePlugin);
  } catch {
    return [];
  }
}

interface PluginStoreData {
  enabledMap: Record<string, boolean>;
  grantedPermissionsMap: Record<string, boolean>;
  workspaceRoots?: string[];
}

export interface PluginDebugLogEntry {
  id: string;
  pluginId?: string;
  timestamp: string;
  level: "info" | "warn" | "error";
  message: string;
  details?: unknown;
}

const store = new Store<{ plugins: PluginStoreData }>({
  name: "crab-plugins",
  defaults: {
    plugins: {
      enabledMap: {},
      grantedPermissionsMap: {},
      workspaceRoots: [],
    },
  },
});

let cachedState: PluginState[] = [];
let currentWorkspaceRoot: string | undefined;
const activeWatchers: FSWatcher[] = [];
const pluginDebugLogs: PluginDebugLogEntry[] = [];

export function logPluginDebug(
  level: "info" | "warn" | "error",
  message: string,
  pluginId?: string,
  details?: unknown,
) {
  const entry: PluginDebugLogEntry = {
    id: Math.random().toString(36).slice(2, 9),
    pluginId,
    timestamp: new Date().toLocaleTimeString(),
    level,
    message,
    details,
  };
  pluginDebugLogs.push(entry);
  if (pluginDebugLogs.length > 200) {
    pluginDebugLogs.shift();
  }
  
  BrowserWindow.getAllWindows().forEach((win) => {
    win.webContents.send("plugins:debug-log", entry);
  });
}

function broadcastPluginsChanged() {
  BrowserWindow.getAllWindows().forEach((win) => {
    win.webContents.send("plugins:changed");
  });
}

let watchDebounceTimer: NodeJS.Timeout | null = null;
function triggerDebouncedScan() {
  if (watchDebounceTimer) clearTimeout(watchDebounceTimer);
  watchDebounceTimer = setTimeout(async () => {
    await scanPlugins(currentWorkspaceRoot);
    broadcastPluginsChanged();
  }, 300);
}

function setupWatchers(dirs: string[]) {
  
  for (const w of activeWatchers) {
    try {
      w.close();
    } catch {}
  }
  activeWatchers.length = 0;

  
  if (!getGeneralSettings().pluginDebugMode) return;

  for (const dir of dirs) {
    try {
      const watcher = watch(dir, { recursive: true }, () => {
        triggerDebouncedScan();
      });
      activeWatchers.push(watcher);
    } catch {
      
    }
  }
}

async function ensureDir(dirPath: string): Promise<void> {
  try {
    await fs.mkdir(dirPath, { recursive: true });
  } catch (err) {
    
  }
}

function normalizeWorkspaceRoot(workspaceRoot?: string): string | null {
  const root = workspaceRoot?.trim();
  if (!root || /^ssh:\/\//i.test(root)) return null;
  return resolve(root);
}

function workspacePluginsDir(workspaceRoot: string): string {
  return join(workspaceRoot, ".crab", "plugins");
}

function rememberWorkspaceRoot(workspaceRoot: string): string[] {
  const pluginData = store.get("plugins");
  const roots = Array.from(
    new Set([...(pluginData.workspaceRoots ?? []), workspaceRoot]),
  ).filter(Boolean);
  pluginData.workspaceRoots = roots;
  store.set("plugins", pluginData);
  return roots;
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await fs.access(path);
    return true;
  } catch {
    return false;
  }
}

async function pluginFolderNames(parentDir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(parentDir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

async function copyPluginFolder(
  sourceDir: string,
  targetDir: string,
  replaceExisting: boolean,
): Promise<void> {
  if (!(await pathExists(join(sourceDir, "plugin.json")))) return;
  if (!replaceExisting && (await pathExists(targetDir))) return;
  if (replaceExisting) await fs.rm(targetDir, { recursive: true, force: true });
  await ensureDir(join(targetDir, ".."));
  await fs.cp(sourceDir, targetDir, { recursive: true, force: true });
}

async function mirrorWorkspacePluginsToCanonical(
  workspaceRoot: string,
): Promise<void> {
  const localDir = workspacePluginsDir(workspaceRoot);
  for (const folderName of await pluginFolderNames(localDir)) {
    const canonicalDir = join(GLOBAL_PLUGINS_DIR, folderName);
    if (await pathExists(canonicalDir)) continue;
    await copyPluginFolder(join(localDir, folderName), canonicalDir, false);
  }
}

async function syncCanonicalPluginsToWorkspace(
  workspaceRoot: string,
): Promise<void> {
  const localDir = workspacePluginsDir(workspaceRoot);
  await ensureDir(localDir);
  for (const folderName of await pluginFolderNames(GLOBAL_PLUGINS_DIR)) {
    await copyPluginFolder(
      join(GLOBAL_PLUGINS_DIR, folderName),
      join(localDir, folderName),
      false,
    );
  }
}

async function replicateCanonicalPlugin(
  folderName: string,
  workspaceRoot: string,
): Promise<void> {
  const roots = rememberWorkspaceRoot(workspaceRoot);
  const canonicalDir = join(GLOBAL_PLUGINS_DIR, folderName);
  for (const root of roots) {
    if (!(await pathExists(root))) continue;
    await copyPluginFolder(
      canonicalDir,
      join(workspacePluginsDir(root), folderName),
      true,
    );
  }
}

async function loadPluginFromDir(dirPath: string): Promise<PluginState | null> {
  try {
    const manifestPath = join(dirPath, "plugin.json");
    const raw = await fs.readFile(manifestPath, "utf-8");
    if (raw.length > 256_000) throw new Error("plugin.json is too large.");
    const manifest = JSON.parse(raw) as PluginManifest;
    const validationError = validateManifest(manifest, dirPath);
    if (validationError) {
      logPluginDebug("error", validationError, manifest.id);
      return null;
    }
    const pluginStore = store.get("plugins");
    const enabled = pluginStore.enabledMap[manifest.id] ?? false;
    const grantedPermissions =
      pluginStore.grantedPermissionsMap[manifest.id] ?? false;
    let status: PluginState["status"] = "disabled";
    if (enabled)
      status =
        (manifest.permissions?.length ?? 0) > 0 && !grantedPermissions
          ? "pending_permissions"
          : "active";
    return {
      id: manifest.id,
      manifest,
      enabled,
      grantedPermissions,
      path: dirPath,
      status,
    };
  } catch (error) {
    logPluginDebug(
      "error",
      `Could not load plugin: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
}

export async function scanPlugins(
  workspaceRoot?: string,
): Promise<PluginState[]> {
  const normalizedRoot = normalizeWorkspaceRoot(
    workspaceRoot ?? currentWorkspaceRoot,
  );
  currentWorkspaceRoot = normalizedRoot ?? undefined;
  await ensureDir(GLOBAL_PLUGINS_DIR);
  if (!normalizedRoot) {
    setupWatchers([]);
    cachedState = [];
    return [];
  }

  rememberWorkspaceRoot(normalizedRoot);
  const localDir = workspacePluginsDir(normalizedRoot);
  await ensureDir(localDir);
  await mirrorWorkspacePluginsToCanonical(normalizedRoot);
  await syncCanonicalPluginsToWorkspace(normalizedRoot);
  const dirs = [localDir];

  setupWatchers(dirs);

  const plugins: PluginState[] = [];
  const seenIds = new Set<string>();

  for (const parentDir of dirs) {
    try {
      const entries = await fs.readdir(parentDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const pluginPath = join(parentDir, entry.name);
          const loaded = await loadPluginFromDir(pluginPath);
          if (loaded && !seenIds.has(loaded.id)) {
            seenIds.add(loaded.id);
            plugins.push(loaded);
          }
        }
      }
    } catch (err) {
      
    }
  }

  cachedState = plugins;
  return plugins;
}

export function getCachedPlugins(): PluginState[] {
  return cachedState;
}

export function getActiveDynamicTools(): ToolDef[] {
  const tools: ToolDef[] = [];
  for (const plugin of cachedState) {
    if (
      plugin.status === "active" &&
      plugin.grantedPermissions &&
      plugin.manifest.permissions?.includes("agentTools") &&
      plugin.manifest.contributes?.agentTools
    ) {
      for (const tool of plugin.manifest.contributes.agentTools) {
        tools.push({
          ...tool,
          name: `plugin_${plugin.id.replace(/[^a-zA-Z0-9]/g, "_")}_${tool.name}`,
        });
      }
    }
  }
  return tools;
}

export async function executePluginTool(
  toolName: string,
  args: Record<string, unknown>,
): Promise<{ text: string }> {
  for (const plugin of cachedState) {
    if (plugin.status !== "active") continue;
    const prefix = `plugin_${plugin.id.replace(/[^a-zA-Z0-9]/g, "_")}_`;
    if (!toolName.startsWith(prefix)) continue;
    const originalToolName = toolName.slice(prefix.length);
    if (
      !plugin.grantedPermissions ||
      !plugin.manifest.permissions?.includes("agentTools")
    )
      return {
        text: `Error: ${plugin.manifest.name} lacks approved agentTools permission.`,
      };
    const definition = plugin.manifest.contributes?.agentTools?.find(
      (tool) => tool.name === originalToolName,
    );
    if (!definition)
      return {
        text: `Error: plugin tool '${originalToolName}' is not declared.`,
      };
    const validation = validateToolArguments(definition.parameters, args);
    if (!validation.ok)
      return {
        text: `Error: invalid plugin arguments: ${validation.errors.join("; ")}`,
      };
    if (!plugin.manifest.main)
      return { text: `Error: ${plugin.manifest.name} has no backend entry.` };
    try {
      const scriptPath = await assertPluginFile(
        plugin.path,
        plugin.manifest.main,
      );
      if (
        getGeneralSettings().pluginDebugMode &&
        require.cache[require.resolve(scriptPath)]
      )
        delete require.cache[require.resolve(scriptPath)];
      const pluginModule = require(scriptPath);
      const handler = pluginModule[originalToolName];
      if (typeof handler !== "function")
        return {
          text: `Error: plugin backend does not export '${originalToolName}'.`,
        };
      logPluginDebug(
        "info",
        `Executing dynamic tool '${originalToolName}'`,
        plugin.id,
      );
      const result = await Promise.race([
        Promise.resolve(
          handler(args, {
            pluginPath: plugin.path,
            permissions: [...(plugin.manifest.permissions ?? [])],
          }),
        ),
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  `Plugin tool timed out after ${PLUGIN_TOOL_TIMEOUT_MS / 1000}s.`,
                ),
              ),
            PLUGIN_TOOL_TIMEOUT_MS,
          ),
        ),
      ]);
      let text =
        typeof result === "string" ? result : JSON.stringify(result, null, 2);
      text = String(text ?? "").replace(
        /\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,})\b/g,
        "[redacted secret]",
      );
      if (text.length > MAX_PLUGIN_OUTPUT_CHARS)
        text = `${text.slice(0, MAX_PLUGIN_OUTPUT_CHARS)}\n[plugin output truncated]`;
      logPluginDebug("info", `Tool '${originalToolName}' succeeded`, plugin.id);
      return { text };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logPluginDebug(
        "error",
        `Error executing tool '${originalToolName}': ${message}`,
        plugin.id,
      );
      return { text: `Error executing plugin tool '${toolName}': ${message}` };
    }
  }
  return {
    text: `Error: plugin tool ${toolName} was not found or is inactive.`,
  };
}

export async function readPluginFile(filePath: string): Promise<string> {
  for (const plugin of cachedState) {
    try {
      const target = await assertPluginFile(plugin.path, filePath);
      const stat = await fs.stat(target);
      if (!stat.isFile()) continue;
      if (stat.size > MAX_PLUGIN_FILE_BYTES)
        throw new Error("Plugin file exceeds the 2 MB read limit.");
      return await fs.readFile(target, "utf-8");
    } catch {
      continue;
    }
  }
  throw new Error("File is not inside a registered plugin directory.");
}

export async function togglePlugin(
  pluginId: string,
  enabled: boolean,
  workspaceRoot?: string,
): Promise<PluginState[]> {
  const pluginData = store.get("plugins");
  pluginData.enabledMap[pluginId] = enabled;
  store.set("plugins", pluginData);
  logPluginDebug(
    "info",
    `Plugin ${enabled ? "enabled" : "disabled"}`,
    pluginId,
  );
  return scanPlugins(workspaceRoot ?? currentWorkspaceRoot);
}

export async function grantPluginPermissions(
  pluginId: string,
  workspaceRoot?: string,
): Promise<PluginState[]> {
  const pluginData = store.get("plugins");
  pluginData.grantedPermissionsMap[pluginId] = true;
  store.set("plugins", pluginData);
  logPluginDebug("info", `Permissions granted`, pluginId);
  return scanPlugins(workspaceRoot ?? currentWorkspaceRoot);
}

export async function createDevPluginTemplate(
  name: string,
  workspaceRoot?: string,
): Promise<{
  success: boolean;
  pluginId?: string;
  path?: string;
  error?: string;
}> {
  try {
    const normalizedRoot = normalizeWorkspaceRoot(
      workspaceRoot ?? currentWorkspaceRoot,
    );
    if (!normalizedRoot) {
      return {
        success: false,
        error: "Select a local project before creating a plugin.",
      };
    }
    rememberWorkspaceRoot(normalizedRoot);
    const safeName =
      name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-") || "my-dev-plugin";
    const canonicalDir = join(GLOBAL_PLUGINS_DIR, safeName);

    await fs.rm(canonicalDir, { recursive: true, force: true });
    await ensureDir(canonicalDir);

    const pluginId = `dev.plugin.${safeName}`;
    const manifest: PluginManifest = {
      id: pluginId,
      name: name.trim() || "My Dev Plugin",
      version: "1.0.0",
      description:
        "Dev plugin starter created for debugging and fast iteration.",
      author: "Developer",
      main: "main.js",
      permissions: ["agentTools", "ui", "fs"],
      contributes: {
        agentTools: [
          {
            name: "sample_action",
            description: "Sample agent dynamic action",
            parameters: {
              type: "object",
              properties: {
                message: { type: "string", description: "Message to process" },
              },
            },
          },
        ],
        views: {
          sidebar: [
            {
              id: `${safeName}-view`,
              title: name.trim() || "My Dev Plugin",
              entry: "App.tsx",
            },
          ],
        },
      },
    };

    const appTsx = `import React, { useState } from 'react'

export const App: React.FC = () => {
  const [count, setCount] = useState(0)

  return (
    <div className="dev-plugin-root">
      <div className="dev-plugin-header">
        <h3>🚀 ${name.trim() || "My Dev Plugin"}</h3>
        <span className="badge">Dev Mode</span>
      </div>
      <p className="desc">
        Edit <code>App.tsx</code> or <code>App.css</code> to see live updates instantly!
      </p>
      <div className="counter-row">
        <button className="btn" onClick={() => setCount((c) => c + 1)}>
          Click count: {count}
        </button>
        <button className="btn btn-sec" onClick={() => console.log('Plugin debug log test!', { count, time: Date.now() })}>
          Log to Console
        </button>
      </div>
    </div>
  )
}

export default App
`;

    const appCss = `.dev-plugin-root {
  padding: 16px;
  background: var(--color-bg-secondary, #181825);
  border-radius: 8px;
  border: 1px dashed var(--color-border, #45475a);
  color: var(--color-text, #cdd6f4);
  font-family: system-ui, sans-serif;
}
.dev-plugin-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.dev-plugin-header h3 {
  margin: 0;
  font-size: 1.05rem;
  color: #cba6f7;
}
.badge {
  background: #a6e3a1;
  color: #11111b;
  font-size: 0.7rem;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
}
.desc {
  font-size: 0.85rem;
  opacity: 0.8;
  margin-bottom: 16px;
}
.desc code {
  background: rgba(255, 255, 255, 0.1);
  padding: 2px 5px;
  border-radius: 3px;
}
.counter-row {
  display: flex;
  gap: 8px;
}
.btn {
  padding: 6px 12px;
  background: #89b4fa;
  color: #11111b;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-weight: 600;
}
.btn-sec {
  background: rgba(255, 255, 255, 0.1);
  color: #cdd6f4;
}
.btn:hover {
  opacity: 0.9;
}
`;

    const mainJs = `/**
 * Backend Node.js process script for dynamic agent tools
 */
module.exports = {
  sample_action: async (args, context) => {
    const msg = args.message || 'No message provided'
    console.log('[DevPlugin Backend] sample_action executed with:', args)
    return 'Sample action result: Success! Processed message: ' + msg
  }
}
`;

    await fs.writeFile(
      join(canonicalDir, "plugin.json"),
      JSON.stringify(manifest, null, 2),
      "utf-8",
    );
    await fs.writeFile(join(canonicalDir, "App.tsx"), appTsx, "utf-8");
    await fs.writeFile(join(canonicalDir, "App.css"), appCss, "utf-8");
    await fs.writeFile(join(canonicalDir, "main.js"), mainJs, "utf-8");
    await replicateCanonicalPlugin(safeName, normalizedRoot);
    const targetDir = join(workspacePluginsDir(normalizedRoot), safeName);

    
    const pluginData = store.get("plugins");
    pluginData.enabledMap[pluginId] = true;
    pluginData.grantedPermissionsMap[pluginId] = true;
    store.set("plugins", pluginData);

    logPluginDebug(
      "info",
      `Created dev plugin template at ${targetDir}`,
      pluginId,
    );
    await scanPlugins(normalizedRoot);
    broadcastPluginsChanged();

    return { success: true, pluginId, path: targetDir };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  }
}

export async function installPluginFromGithub(
  repoUrl: string,
  workspaceRoot?: string,
): Promise<{ success: boolean; pluginId?: string; error?: string }> {
  try {
    const normalizedRoot = normalizeWorkspaceRoot(
      workspaceRoot ?? currentWorkspaceRoot,
    );
    if (!normalizedRoot) {
      return {
        success: false,
        error: "Select a local project before installing a plugin.",
      };
    }
    rememberWorkspaceRoot(normalizedRoot);
    await ensureDir(GLOBAL_PLUGINS_DIR);
    const cleanName = basename(repoUrl.replace(/\.git$/i, "")).replace(
      /[^a-zA-Z0-9_-]+/g,
      "-",
    );
    const targetDir = join(GLOBAL_PLUGINS_DIR, cleanName);

    try {
      await fs.rm(targetDir, { recursive: true, force: true });
    } catch {}

    await cloneGithubPlugin(repoUrl.trim(), targetDir);
    const loaded = await loadPluginFromDir(targetDir);
    if (!loaded) {
      await fs.rm(targetDir, { recursive: true, force: true });
      return {
        success: false,
        error: "Directory cloned, but invalid or missing plugin.json",
      };
    }

    await replicateCanonicalPlugin(cleanName, normalizedRoot);
    await scanPlugins(normalizedRoot);
    broadcastPluginsChanged();
    return { success: true, pluginId: loaded.id };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  }
}

export async function installPluginFromPath(
  sourcePath: string,
  workspaceRoot?: string,
): Promise<{ success: boolean; pluginId?: string; error?: string }> {
  try {
    const normalizedRoot = normalizeWorkspaceRoot(
      workspaceRoot ?? currentWorkspaceRoot,
    );
    if (!normalizedRoot) {
      return {
        success: false,
        error: "Select a local project before installing a plugin.",
      };
    }
    rememberWorkspaceRoot(normalizedRoot);
    await ensureDir(GLOBAL_PLUGINS_DIR);
    const folderName = basename(sourcePath).replace(/[^a-zA-Z0-9_-]+/g, "-");
    const targetDir = join(GLOBAL_PLUGINS_DIR, folderName);

    await fs.rm(targetDir, { recursive: true, force: true });
    await fs.cp(sourcePath, targetDir, { recursive: true, force: true });
    const loaded = await loadPluginFromDir(targetDir);
    if (!loaded) {
      await fs.rm(targetDir, { recursive: true, force: true });
      return { success: false, error: "Missing or invalid plugin.json" };
    }

    await replicateCanonicalPlugin(folderName, normalizedRoot);
    await scanPlugins(normalizedRoot);
    broadcastPluginsChanged();
    return { success: true, pluginId: loaded.id };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  }
}

export async function uninstallPlugin(
  pluginId: string,
  workspaceRoot?: string,
): Promise<PluginState[]> {
  const plugin = cachedState.find((p) => p.id === pluginId);
  if (plugin) {
    const folderName = basename(plugin.path);
    try {
      const pluginData = store.get("plugins");
      const roots = Array.from(
        new Set([
          ...(pluginData.workspaceRoots ?? []),
          normalizeWorkspaceRoot(workspaceRoot ?? currentWorkspaceRoot) ?? "",
        ]),
      ).filter(Boolean);
      await fs.rm(join(GLOBAL_PLUGINS_DIR, folderName), {
        recursive: true,
        force: true,
      });
      for (const root of roots) {
        await fs.rm(join(workspacePluginsDir(root), folderName), {
          recursive: true,
          force: true,
        });
      }
    } catch {}
    const pluginData = store.get("plugins");
    delete pluginData.enabledMap[pluginId];
    delete pluginData.grantedPermissionsMap[pluginId];
    store.set("plugins", pluginData);
  }
  const next = await scanPlugins(workspaceRoot ?? currentWorkspaceRoot);
  broadcastPluginsChanged();
  return next;
}

export function registerPluginsIpc(ipcMain: IpcMain): void {
  handleIpc("plugins:list", (_e, workspaceRoot?: string) =>
    scanPlugins(workspaceRoot),
  );
  handleIpc(
    "plugins:toggle",
    (_e, pluginId: string, enabled: boolean, workspaceRoot?: string) =>
      togglePlugin(pluginId, enabled, workspaceRoot),
  );
  handleIpc(
    "plugins:grant-permissions",
    (_e, pluginId: string, workspaceRoot?: string) =>
      grantPluginPermissions(pluginId, workspaceRoot),
  );
  handleIpc(
    "plugins:install-github",
    (_e, repoUrl: string, workspaceRoot?: string) =>
      installPluginFromGithub(repoUrl, workspaceRoot),
  );
  handleIpc(
    "plugins:install-path",
    (_e, sourcePath: string, workspaceRoot?: string) =>
      installPluginFromPath(sourcePath, workspaceRoot),
  );
  handleIpc(
    "plugins:uninstall",
    (_e, pluginId: string, workspaceRoot?: string) =>
      uninstallPlugin(pluginId, workspaceRoot),
  );
  handleIpc("plugins:read-file", async (_e, filePath: string) =>
    readPluginFile(filePath),
  );
  handleIpc(
    "plugins:create-dev-template",
    (_e, name: string, workspaceRoot?: string) =>
      createDevPluginTemplate(name, workspaceRoot),
  );
  handleIpc("plugins:get-debug-logs", () => pluginDebugLogs);
  handleIpc("plugins:fetch-marketplace", () => fetchMarketplacePlugins());
}
