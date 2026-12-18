import { AsyncLocalStorage } from "node:async_hooks";
import type { ChatTools } from "../shared/chatTools";
import type { LoadedPlugin, PluginSessionSnapshot } from "./crabplugins/types";

// Each asynchronous agent turn gets its own view. Never mutate the shared registry.
export const turnTools = new AsyncLocalStorage<ChatTools>();
export const skillAllowed = (name: string) =>
  !turnTools.getStore()?.skills?.includes(name);
export const serverAllowed = (server: { id: string }) =>
  !turnTools.getStore()?.mcp?.includes(server.id);
export const pluginAllowed = (plugin: LoadedPlugin) =>
  !turnTools.getStore()?.plugins?.includes(plugin.qualifiedName);
export function forTurn(snapshot: PluginSessionSnapshot) {
  if (!turnTools.getStore()?.plugins?.length) return snapshot;
  const plugins = snapshot.plugins.filter(pluginAllowed);
  const denied = snapshot.plugins.filter((p) => !pluginAllowed(p));
  const skills = new Set(denied.flatMap((p) => p.components.skills));
  const servers = new Set(denied.flatMap((p) => p.components.mcpServers));
  const hooks = new Set(denied.flatMap((p) => p.components.hooks));
  const bins = new Set(denied.map((p) => p.components.binDir));
  return {
    ...snapshot,
    plugins,
    skills: snapshot.skills.filter((s) => !skills.has(s)),
    mcpServers: snapshot.mcpServers.filter((s) => !servers.has(s)),
    hooks: snapshot.hooks.filter((h) => !hooks.has(h)),
    pathEntries: snapshot.pathEntries.filter((p) => !bins.has(p)),
  };
}
