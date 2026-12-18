







import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { initPlugin } from "./crabplugins/init";
import type { InitResult } from "./crabplugins/init";
import {
  PLUGIN_MANIFEST_DIR,
  PLUGIN_MANIFEST_FILE,
  isKebabCase,
  pluginCacheRoot,
  toKebabCase,
} from "./crabplugins/paths";

 
export const LOCAL_MARKETPLACE = "plugin-dir";

 
export function localPluginsRoot(): string {
  return join(pluginCacheRoot(), "local");
}

async function isPluginDirectory(directory: string): Promise<boolean> {
  try {
    const manifest = join(directory, PLUGIN_MANIFEST_DIR, PLUGIN_MANIFEST_FILE);
    return (await stat(manifest)).isFile();
  } catch {
    return false;
  }
}





export async function listLocalPluginDirs(): Promise<string[]> {
  const root = localPluginsRoot();
  let entries: string[];
  try {
    entries = (await readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => join(root, entry.name));
  } catch {
    return [];
  }

  const directories: string[] = [];
  for (const entry of entries) {
    if (await isPluginDirectory(entry)) directories.push(entry);
  }
  return directories.sort();
}

let registeredLocalPluginDirs: string[] = [];

 
export function getRegisteredLocalPluginDirs(): string[] {
  return [...registeredLocalPluginDirs];
}






export async function refreshRegisteredLocalPluginDirs(): Promise<{
  changed: boolean;
  directories: string[];
}> {
  const next = await listLocalPluginDirs();
  const changed = next.join("\u0000") !== registeredLocalPluginDirs.join("\u0000");
  registeredLocalPluginDirs = next;
  return { changed, directories: [...registeredLocalPluginDirs] };
}

 
export function isLocalPluginRoot(root: string): boolean {
  const base = localPluginsRoot();
  return root === base || root.startsWith(base + "/") || root.startsWith(base + "\\");
}

export interface CreateLocalPluginOptions {
  name: string;
  description?: string;
  author?: string;
  version?: string;
   
  include?: {
    commands?: boolean;
    skills?: boolean;
    agents?: boolean;
    hooks?: boolean;
  };
   
  force?: boolean;
}

export interface CreateLocalPluginResult extends InitResult {
   
  id?: string;
}





export async function createLocalPlugin(
  options: CreateLocalPluginOptions,
): Promise<CreateLocalPluginResult> {
  const requested = options.name?.trim() ?? "";
  if (requested === "") {
    return { ok: false, error: "Give the plugin a name." };
  }

  const name = isKebabCase(requested) ? requested : toKebabCase(requested);
  if (name === "") {
    return {
      ok: false,
      error: `"${requested}" cannot be turned into a plugin name. Use latin letters, digits and hyphens.`,
    };
  }

  const directory = join(localPluginsRoot(), name);
  const result = await initPlugin({
    directory,
    name,
    description: options.description,
    author: options.author,
    version: options.version,
    include: options.include,
    force: options.force,
  });

  if (!result.ok) return result;
  return { ...result, id: `${name}@${LOCAL_MARKETPLACE}` };
}

 
export async function removeLocalPlugin(
  nameOrRoot: string,
): Promise<{ ok: boolean; error?: string }> {
  const candidate = nameOrRoot.includes("/") || nameOrRoot.includes("\\")
    ? nameOrRoot
    : join(localPluginsRoot(), nameOrRoot.split("@")[0] ?? nameOrRoot);

  if (!isLocalPluginRoot(candidate) || candidate === localPluginsRoot()) {
    return { ok: false, error: "That path is not a local plugin." };
  }
  if (!(await isPluginDirectory(candidate))) {
    return { ok: false, error: "No local plugin was found there." };
  }

  await rm(candidate, { recursive: true, force: true });
  return { ok: true };
}
