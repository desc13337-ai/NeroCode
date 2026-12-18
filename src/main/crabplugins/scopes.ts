














import type {
  MarketplaceEntrySource,
  PluginScope,
  PluginSettingsFile,
  PluginUserConfigValue,
} from "./types";
import { PLUGIN_SCOPES } from "./types";
import {
  isReadOnlyScope,
  legacySettingsPathFor,
  settingsPathFor,
} from "./paths";
import { describeError, pathExists, readJsonFile, writeJsonFile } from "./fsutil";

 
export const SCOPE_PRECEDENCE: PluginScope[] = [...PLUGIN_SCOPES];

export function isPluginScope(value: string): value is PluginScope {
  return (PLUGIN_SCOPES as readonly string[]).includes(value);
}

export function describeScope(scope: PluginScope): string {
  switch (scope) {
    case "user":
      return "user settings (all projects)";
    case "project":
      return "project settings (shared with the team)";
    case "local":
      return "local settings (this project, not committed)";
    case "managed":
      return "managed policy (read-only)";
    default:
      return scope;
  }
}

export interface ScopeSettings {
  scope: PluginScope;
  path: string | null;
  exists: boolean;
  readOnly: boolean;
  data: PluginSettingsFile;
  error: string | null;
}

 
export async function readScopeSettings(
  scope: PluginScope,
  projectRoot: string | null,
): Promise<ScopeSettings> {
  const primary = settingsPathFor(scope, projectRoot);
  const legacy = legacySettingsPathFor(scope, projectRoot);
  const readOnly = isReadOnlyScope(scope);

  const path =
    primary && (await pathExists(primary))
      ? primary
      : legacy && (await pathExists(legacy))
        ? legacy
        : primary;

  if (!path) {
    return { scope, path: null, exists: false, readOnly, data: {}, error: null };
  }

  const read = await readJsonFile<PluginSettingsFile>(path);
  return {
    scope,
    path,
    exists: read.raw !== null,
    readOnly,
    data: read.data ?? {},
    error: read.error,
  };
}

export async function readAllScopes(
  projectRoot: string | null,
): Promise<ScopeSettings[]> {
  return Promise.all(
    SCOPE_PRECEDENCE.map((scope) => readScopeSettings(scope, projectRoot)),
  );
}

 
export async function updateScopeSettings(
  scope: PluginScope,
  projectRoot: string | null,
  mutate: (data: PluginSettingsFile) => void,
): Promise<{ ok: boolean; path?: string; error?: string }> {
  if (isReadOnlyScope(scope)) {
    return { ok: false, error: `The ${scope} scope is read-only.` };
  }
  const current = await readScopeSettings(scope, projectRoot);
  const target = current.path ?? settingsPathFor(scope, projectRoot);
  if (!target) {
    return { ok: false, error: `The ${scope} scope needs an open project.` };
  }
  if (current.error) {
    return { ok: false, error: `${target} is not valid JSON: ${current.error}` };
  }
  const data: PluginSettingsFile = { ...current.data };
  mutate(data);
  try {
    await writeJsonFile(target, data);
    return { ok: true, path: target };
  } catch (error) {
    return { ok: false, error: describeError(error) };
  }
}

export interface EnabledPluginEntry {
  enabled: boolean;
  scope: PluginScope;
}

 
export function mergeEnabledPlugins(
  scopes: ScopeSettings[],
): Map<string, EnabledPluginEntry> {
  const merged = new Map<string, EnabledPluginEntry>();
  for (const scope of scopes) {
    const entries = scope.data.enabledPlugins;
    if (!entries || typeof entries !== "object") continue;
    for (const [id, enabled] of Object.entries(entries)) {
      if (typeof enabled !== "boolean") continue;
      merged.set(id, { enabled, scope: scope.scope });
    }
  }
  return merged;
}

export interface KnownMarketplaceEntry {
  name: string;
  source: MarketplaceEntrySource;
  scope: PluginScope;
}

export function mergeKnownMarketplaces(
  scopes: ScopeSettings[],
): Map<string, KnownMarketplaceEntry> {
  const merged = new Map<string, KnownMarketplaceEntry>();
  for (const scope of scopes) {
    const entries = scope.data.extraKnownMarketplaces;
    if (!entries || typeof entries !== "object") continue;
    for (const [name, value] of Object.entries(entries)) {
      if (!value || typeof value !== "object") continue;
      const source = (value as { source?: MarketplaceEntrySource }).source;
      if (source === undefined) continue;
      merged.set(name, { name, source, scope: scope.scope });
    }
  }
  return merged;
}

 
export function mergePluginConfig(
  scopes: ScopeSettings[],
  id: string,
): Record<string, PluginUserConfigValue> {
  const merged: Record<string, PluginUserConfigValue> = {};
  for (const scope of scopes) {
    const config = scope.data.pluginConfig;
    if (!config || typeof config !== "object") continue;
    const values = config[id];
    if (!values || typeof values !== "object") continue;
    Object.assign(merged, values as Record<string, PluginUserConfigValue>);
  }
  return merged;
}

export async function setPluginEnabled(
  id: string,
  enabled: boolean,
  scope: PluginScope,
  projectRoot: string | null,
): Promise<{ ok: boolean; path?: string; error?: string }> {
  return updateScopeSettings(scope, projectRoot, (data) => {
    data.enabledPlugins = { ...(data.enabledPlugins ?? {}), [id]: enabled };
  });
}

 
export async function removePluginEntry(
  id: string,
  scope: PluginScope,
  projectRoot: string | null,
): Promise<{ ok: boolean; path?: string; error?: string }> {
  return updateScopeSettings(scope, projectRoot, (data) => {
    if (data.enabledPlugins) {
      const next = { ...data.enabledPlugins };
      delete next[id];
      data.enabledPlugins = next;
    }
    if (data.pluginConfig) {
      const next = { ...data.pluginConfig };
      delete next[id];
      data.pluginConfig = next;
    }
  });
}

export async function addKnownMarketplace(
  name: string,
  source: MarketplaceEntrySource,
  scope: PluginScope,
  projectRoot: string | null,
): Promise<{ ok: boolean; path?: string; error?: string }> {
  return updateScopeSettings(scope, projectRoot, (data) => {
    data.extraKnownMarketplaces = {
      ...(data.extraKnownMarketplaces ?? {}),
      [name]: { source },
    };
  });
}

export async function removeKnownMarketplace(
  name: string,
  scope: PluginScope,
  projectRoot: string | null,
): Promise<{ ok: boolean; path?: string; error?: string }> {
  return updateScopeSettings(scope, projectRoot, (data) => {
    if (!data.extraKnownMarketplaces) return;
    const next = { ...data.extraKnownMarketplaces };
    delete next[name];
    data.extraKnownMarketplaces = next;
  });
}

export async function writePluginConfig(
  id: string,
  values: Record<string, PluginUserConfigValue>,
  scope: PluginScope,
  projectRoot: string | null,
): Promise<{ ok: boolean; path?: string; error?: string }> {
  return updateScopeSettings(scope, projectRoot, (data) => {
    const existing = data.pluginConfig?.[id] ?? {};
    data.pluginConfig = {
      ...(data.pluginConfig ?? {}),
      [id]: { ...existing, ...values },
    };
  });
}

 
export function mergeSettingsObjects(
  base: Record<string, unknown>,
  overrides: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    const current = result[key];
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      current &&
      typeof current === "object" &&
      !Array.isArray(current)
    ) {
      result[key] = mergeSettingsObjects(
        current as Record<string, unknown>,
        value as Record<string, unknown>,
      );
    } else {
      result[key] = value;
    }
  }
  return result;
}
