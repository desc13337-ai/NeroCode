







import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { DiagnosticLevel, PluginDiagnostic, PluginScope } from "./types";

 
 
 

export const PLUGIN_MANIFEST_DIR = ".crab-plugin";
 
export const LEGACY_PLUGIN_MANIFEST_DIR = ".claude-plugin";
export const PLUGIN_MANIFEST_FILE = "plugin.json";
export const MARKETPLACE_FILE = "marketplace.json";
export const SKILL_FILE = "SKILL.md";
export const HOOKS_FILE = "hooks.json";
export const MCP_FILE = ".mcp.json";
export const LSP_FILE = ".lsp.json";
export const MONITORS_FILE = "monitors.json";
export const PLUGIN_SETTINGS_FILE = "settings.json";

export const DEFAULT_SKILLS_DIR = "skills";
export const DEFAULT_COMMANDS_DIR = "commands";
export const DEFAULT_AGENTS_DIR = "agents";
export const DEFAULT_HOOKS_DIR = "hooks";
export const DEFAULT_OUTPUT_STYLES_DIR = "output-styles";
export const DEFAULT_THEMES_DIR = "themes";
export const DEFAULT_MONITORS_DIR = "monitors";
export const DEFAULT_BIN_DIR = "bin";

 
export const COMPONENT_DIRS = [
  DEFAULT_SKILLS_DIR,
  DEFAULT_COMMANDS_DIR,
  DEFAULT_AGENTS_DIR,
  DEFAULT_HOOKS_DIR,
  DEFAULT_OUTPUT_STYLES_DIR,
  DEFAULT_THEMES_DIR,
  DEFAULT_MONITORS_DIR,
  DEFAULT_BIN_DIR,
] as const;

 
export const PLUGIN_ROOT_ENV = "CRAB_PLUGIN_ROOT";
 
export const PLUGIN_ROOT_ENV_ALIAS = "CLAUDE_PLUGIN_ROOT";

export const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

 
 
 

export function isKebabCase(value: string): boolean {
  return KEBAB_CASE.test(value);
}

export function toKebabCase(value: string): string {
  return value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

 
export function formatPluginId(plugin: string, marketplace?: string | null): string {
  return marketplace ? `${plugin}@${marketplace}` : plugin;
}

export function parsePluginId(id: string): {
  plugin: string;
  marketplace: string | null;
} {
  const at = id.lastIndexOf("@");
  if (at <= 0) return { plugin: id, marketplace: null };
  return { plugin: id.slice(0, at), marketplace: id.slice(at + 1) || null };
}
export function normalizeMarketplacePluginName(value: string): string {
  const clean=value.trim(); const at=clean.indexOf("@");
  return (at>0?clean.slice(0,at):clean).trim();
}

 
export function qualifyComponentName(
  pluginName: string,
  segments: string[],
  name: string,
): string {
  return [pluginName, ...segments.filter(Boolean), name].join(":");
}

export function diagnostic(
  level: DiagnosticLevel,
  message: string,
  file?: string,
): PluginDiagnostic {
  return file ? { level, message, file } : { level, message };
}

 
 
 

 
export function crabHome(): string {
  return join(homedir(), ".crab");
}

 
export function legacyHome(): string {
  return join(homedir(), ".claude");
}

export function pluginCacheRoot(): string {
  return join(crabHome(), "plugins");
}

export function marketplaceCacheRoot(): string {
  return join(pluginCacheRoot(), "marketplaces");
}

export function installedPluginsRoot(): string {
  return join(pluginCacheRoot(), "installed");
}

 
export function userSkillsDirs(): string[] {
  return [join(crabHome(), "skills"), join(legacyHome(), "skills")];
}

export function projectSkillsDirs(projectRoot: string | null): string[] {
  if (!projectRoot) return [];
  return [
    join(projectRoot, ".crab", "skills"),
    join(projectRoot, ".claude", "skills"),
  ];
}





export function settingsPathFor(
  scope: PluginScope,
  projectRoot: string | null,
): string | null {
  switch (scope) {
    case "user":
      return join(crabHome(), "settings.json");
    case "project":
      return projectRoot ? join(projectRoot, ".crab", "settings.json") : null;
    case "local":
      return projectRoot
        ? join(projectRoot, ".crab", "settings.local.json")
        : null;
    case "managed":
      return process.platform === "darwin"
        ? "/Library/Application Support/CrabCode/managed-settings.json"
        : process.platform === "win32"
          ? join(
              process.env.PROGRAMDATA ?? "C:\\ProgramData",
              "CrabCode",
              "managed-settings.json",
            )
          : "/etc/crab-code/managed-settings.json";
    default:
      return null;
  }
}

 
export function legacySettingsPathFor(
  scope: PluginScope,
  projectRoot: string | null,
): string | null {
  switch (scope) {
    case "user":
      return join(legacyHome(), "settings.json");
    case "project":
      return projectRoot ? join(projectRoot, ".claude", "settings.json") : null;
    case "local":
      return projectRoot
        ? join(projectRoot, ".claude", "settings.local.json")
        : null;
    default:
      return null;
  }
}

export function isReadOnlyScope(scope: PluginScope): boolean {
  return scope === "managed";
}

 
export function directoryPluginName(root: string): string {
  const name = root.split(/[\\/]/).filter(Boolean).pop() ?? "plugin";
  return isKebabCase(name) ? name : toKebabCase(name) || "plugin";
}

 
 
 

 
export function isContained(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

 
export function isPluginRelativePath(value: string): boolean {
  if (value.trim() === "") return false;
  const expanded = value
    .replace(/\$\{?CLAUDE_PLUGIN_ROOT\}?/g, ".")
    .replace(/\$\{?CRAB_PLUGIN_ROOT\}?/g, ".");
  if (isAbsolute(expanded)) return false;
  if (expanded.startsWith("~")) return false;
  return true;
}

 
export function resolveInPlugin(
  pluginRoot: string,
  value: string,
): string | null {
  const expanded = value
    .replace(/\$\{?CLAUDE_PLUGIN_ROOT\}?/g, pluginRoot)
    .replace(/\$\{?CRAB_PLUGIN_ROOT\}?/g, pluginRoot);
  const absolute = isAbsolute(expanded) ? expanded : resolve(pluginRoot, expanded);
  return isContained(pluginRoot, absolute) ? absolute : null;
}

 
 
 

 
export function expandEnvTemplate(
  value: string,
  extra: Record<string, string> = {},
): string {
  const lookup = (name: string): string => extra[name] ?? process.env[name] ?? "";
  return value
    .replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_match, name: string) => lookup(name))
    .replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (match, name: string) => {
      const replacement = lookup(name);
      return replacement === "" && !(name in extra) && !(name in process.env)
        ? match
        : replacement;
    });
}

 
 
export function expandInPlugin(value: string, pluginRoot: string): string {
  return expandEnvTemplate(value, {
    [PLUGIN_ROOT_ENV]: pluginRoot,
    [PLUGIN_ROOT_ENV_ALIAS]: pluginRoot,
  });
}

export function pluginProcessEnv(
  pluginRoot: string,
  extra: Record<string, string> = {},
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") env[key] = value;
  }
  env[PLUGIN_ROOT_ENV] = pluginRoot;
  env[PLUGIN_ROOT_ENV_ALIAS] = pluginRoot;
  for (const [key, value] of Object.entries(extra)) {
    env[key] = expandEnvTemplate(value, {
      [PLUGIN_ROOT_ENV]: pluginRoot,
      [PLUGIN_ROOT_ENV_ALIAS]: pluginRoot,
    });
  }
  return env;
}

 
export function withPluginPath(
  env: Record<string, string>,
  pathEntries: string[],
): Record<string, string> {
  if (pathEntries.length === 0) return env;
  const key = process.platform === "win32" ? "Path" : "PATH";
  const current = env[key] ?? process.env[key] ?? "";
  const separator = process.platform === "win32" ? ";" : ":";
  return { ...env, [key]: [...pathEntries, current].filter(Boolean).join(separator) };
}
