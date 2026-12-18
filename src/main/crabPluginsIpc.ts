import {forTurn} from "./turnTools"











import { BrowserWindow, ipcMain } from "electron";
import type { PluginScope, PluginUserConfigValue } from "./crabplugins/types";
import {
  addMarketplace,
  buildSnapshot,
  getPlugin,
  getSnapshot,
  installPlugin,
  invalidateSnapshot,
  listMarketplaces,
  listPlugins,
  removeMarketplace,
  saveUserConfig,
  setEnabled,
  uninstallPlugin,
  updateMarketplace,
  updatePlugin,
} from "./crabplugins/registry";
import type { EngineOptions } from "./crabplugins/registry";
import {
  parsePluginArgs,
  runPluginCommand,
  runReloadCommand,
  runSlashCommand,
} from "./crabplugins/cli";
import { formatReport, validatePath } from "./crabplugins/validate";
import { initMarketplace, initPlugin } from "./crabplugins/init";
import {
  createLocalPlugin,
  getRegisteredLocalPluginDirs,
  localPluginsRoot,
  refreshRegisteredLocalPluginDirs,
  removeLocalPlugin,
} from "./pluginLocal";
import {
  prepareCatalog,
  getStorePlugin,
  listStorePlugins,
  reportInstall,
  storeBaseUrl,
} from "./pluginStore";
import {
  refreshPluginSummary,
  setPluginOptionsProvider,
} from "./pluginBridge";
import { isPluginScope } from "./crabplugins/scopes";
import { normalizeMarketplacePluginName } from "./crabplugins/paths";
import { runMatchingHooks } from "./crabplugins/hooksRuntime";
import type { HookPayload } from "./crabplugins/hooksRuntime";
import { aggregateHookResults } from "./crabplugins/hooksRuntime";
import type { PluginHookEvent } from "./crabplugins/types";
import { preparePluginInvocation } from "./crabplugins/instructionRuntime";

 
const startupArgs = parsePluginArgs(process.argv.slice(1));

let projectRoot: string | null = null;

 
export function setCrabPluginsProjectRoot(root: string | null): void {
  const next = root && root.trim() !== "" ? root : null;
  if (next === projectRoot) return;
  projectRoot = next;
  
  invalidateSnapshot();
  broadcastChanged();
}

 
export function crabPluginsOptions(): EngineOptions {
  return {
    projectRoot,
    devPluginDirs: [
      ...startupArgs.devPluginDirs,
      ...getRegisteredLocalPluginDirs(),
    ],
    pluginUrls: startupArgs.pluginUrls,
  };
}

function broadcastChanged(): void {
  void refreshPluginSummary();
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send("crabplugins:changed");
    }
  }
}






export async function rescanLocalPlugins(options: {
  broadcast?: boolean;
} = {}): Promise<string[]> {
  const result = await refreshRegisteredLocalPluginDirs();
  invalidateSnapshot();
  if (options.broadcast !== false) broadcastChanged();
  return result.directories;
}

function asScope(value: unknown, fallback: PluginScope = "user"): PluginScope {
  return typeof value === "string" && isPluginScope(value) ? value : fallback;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

 
function handle<T>(
  channel: string,
  handler: (payload: Record<string, unknown>) => Promise<T>,
): void {
  ipcMain.handle(channel, async (_event, payload: unknown) => {
    try {
      return await handler(
        payload && typeof payload === "object"
          ? (payload as Record<string, unknown>)
          : {},
      );
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });
}





export async function dispatchCrabPluginHooks(
  event: PluginHookEvent,
  payload: Omit<HookPayload, "hook_event_name">,
  matcherValue?: string,
): Promise<ReturnType<typeof aggregateHookResults>> {
  const snapshot = await getSnapshot(crabPluginsOptions());
  const results = await runMatchingHooks(
    forTurn(snapshot).hooks,
    event,
    { ...payload, hook_event_name: event },
    { matcherValue, cwd: projectRoot ?? undefined },
  );
  return aggregateHookResults(results);
}

 
export function registerCrabPluginsIpc(): void {
  setPluginOptionsProvider(crabPluginsOptions);
  void rescanLocalPlugins({ broadcast: false }).then(() => refreshPluginSummary());

  handle("crabplugins:set-project-root", async (payload) => {
    setCrabPluginsProjectRoot(asString(payload.projectRoot) || null);
    return { ok: true, projectRoot };
  });

  handle("crabplugins:snapshot", async (payload) => {
    const snapshot =
      payload.refresh === true
        ? await buildSnapshot(crabPluginsOptions())
        : await getSnapshot(crabPluginsOptions());
    return { ok: true, snapshot };
  });

  handle("crabplugins:list", async () => {
    const { plugins } = await listPlugins(crabPluginsOptions());
    return { ok: true, plugins };
  });

  handle("crabplugins:details", async (payload) => {
    const plugin = await getPlugin(asString(payload.id), crabPluginsOptions());
    return plugin
      ? { ok: true, plugin }
      : { ok: false, error: `No plugin matches "${asString(payload.id)}".` };
  });

  handle("crabplugins:marketplaces", async () => {
    const marketplaces = await listMarketplaces(crabPluginsOptions());
    return { ok: true, marketplaces };
  });

  handle("crabplugins:marketplace-add", async (payload) => {
    const result = await addMarketplace(
      asString(payload.source),
      asScope(payload.scope),
      crabPluginsOptions(),
    );
    if (result.ok) {
      invalidateSnapshot();
      broadcastChanged();
    }
    return result;
  });

  handle("crabplugins:marketplace-update", async (payload) => {
    const result = await updateMarketplace(
      asString(payload.name),
      crabPluginsOptions(),
    );
    if (result.ok) {
      invalidateSnapshot();
      broadcastChanged();
    }
    return result;
  });

  handle("crabplugins:marketplace-remove", async (payload) => {
    const result = await removeMarketplace(
      asString(payload.name),
      asScope(payload.scope),
      crabPluginsOptions(),
    );
    if (result.ok) {
      invalidateSnapshot();
      broadcastChanged();
    }
    return result;
  });

  handle("crabplugins:install", async (payload) => {
    const result = await installPlugin(
      asString(payload.id),
      asScope(payload.scope),
      crabPluginsOptions(),
      { refresh: payload.refresh !== false, enable: payload.enable !== false },
    );
    if (result.ok) {
      invalidateSnapshot();
      broadcastChanged();
    }
    return result;
  });

  handle("crabplugins:uninstall", async (payload) => {
    const result = await uninstallPlugin(
      asString(payload.id),
      asScope(payload.scope),
      crabPluginsOptions(),
    );
    if (result.ok) {
      invalidateSnapshot();
      broadcastChanged();
    }
    return result;
  });

  handle("crabplugins:update", async (payload) => {
    const result = await updatePlugin(
      asString(payload.id),
      asScope(payload.scope),
      crabPluginsOptions(),
    );
    if (result.ok) {
      invalidateSnapshot();
      broadcastChanged();
    }
    return result;
  });

  handle("crabplugins:set-enabled", async (payload) => {
    const result = await setEnabled(
      asString(payload.id),
      payload.enabled === true,
      asScope(payload.scope),
      crabPluginsOptions(),
    );
    if (result.ok) {
      invalidateSnapshot();
      broadcastChanged();
    }
    return result;
  });

  handle("crabplugins:save-config", async (payload) => {
    const values =
      payload.values && typeof payload.values === "object"
        ? (payload.values as Record<string, PluginUserConfigValue>)
        : {};
    const result = await saveUserConfig(
      asString(payload.id),
      values,
      asScope(payload.scope),
      crabPluginsOptions(),
    );
    if (result.ok) {
      invalidateSnapshot();
      broadcastChanged();
    }
    return result;
  });

  handle("crabplugins:validate", async (payload) => {
    const report = await validatePath(asString(payload.path));
    return { ok: report.ok, report, output: formatReport(report) };
  });

  handle("crabplugins:init", async (payload) => {
    const directory = asString(payload.directory);
    const result =
      payload.marketplace === true
        ? await initMarketplace({
            directory,
            name: asString(payload.name) || undefined,
            owner: asString(payload.author) || undefined,
            force: payload.force === true,
          })
        : await initPlugin({
            directory,
            name: asString(payload.name) || undefined,
            description: asString(payload.description) || undefined,
            author: asString(payload.author) || undefined,
            force: payload.force === true,
          });
    if (result.ok) broadcastChanged();
    return result;
  });

  handle("crabplugins:command", async (payload) => {
    const raw = asString(payload.input);
    const result = raw.trim().startsWith("/")
      ? await runSlashCommand(raw, crabPluginsOptions())
      : await runPluginCommand(
          Array.isArray(payload.argv)
            ? (payload.argv as unknown[]).map((item) => String(item))
            : raw.split(/\s+/).filter(Boolean),
          crabPluginsOptions(),
        );
    if (result?.changed) broadcastChanged();
    return result ?? { ok: false, output: "Not a plugin command." };
  });

  handle("crabplugins:prepare-instruction", async (payload) => {
    
    
    await rescanLocalPlugins({ broadcast: false });
    const { plugins } = await listPlugins(crabPluginsOptions());
    const requestedKind =
      payload.kind === "command" || payload.kind === "skill"
        ? payload.kind
        : "auto";
    return preparePluginInvocation({
      plugins:plugins.filter(p=>!Array.isArray(payload.excluded)||!payload.excluded.includes(p.qualifiedName)),
      invocation: asString(payload.invocation),
      kind: requestedKind,
    });
  });

  handle("crabplugins:reload", async () => {
    const result = await runReloadCommand(crabPluginsOptions());
    broadcastChanged();
    return result;
  });

  handle("crabplugins:run-hooks", async (payload) => {
    const event = asString(payload.event) as PluginHookEvent;
    const decision = await dispatchCrabPluginHooks(
      event,
      (payload.payload as Omit<HookPayload, "hook_event_name">) ?? {},
      asString(payload.matcherValue) || undefined,
    );
    return { ok: true, decision };
  });

  handle("crabplugins:startup-args", async () => ({
    ok: true,
    devPluginDirs: startupArgs.devPluginDirs,
    pluginUrls: startupArgs.pluginUrls,
    localPluginDirs: getRegisteredLocalPluginDirs(),
  }));

  

  handle("crabplugins:store-list", async (payload) => {
    const result = await listStorePlugins({
      query: asString(payload.query) || undefined,
      category: asString(payload.category) || undefined,
      source: asString(payload.source) || undefined,
    });
    return {
      ok: result.error === undefined,
      plugins: result.plugins,
      categories: result.categories,
      storeUrl: storeBaseUrl(),
      error: result.error,
    };
  });

  handle("crabplugins:store-details", async (payload) => {
    const plugin = await getStorePlugin(asString(payload.id));
    return plugin
      ? { ok: true, plugin }
      : { ok: false, error: "The store does not know that plugin." };
  });

  



  handle("crabplugins:store-install", async (payload) => {
    const requestedId=asString(payload.id).trim();
    if (!requestedId) return {ok:false,error:"Specify which plugin to install."};
    const id=normalizeMarketplacePluginName(requestedId);
    const storeEntry=await getStorePlugin(id);
    if(!storeEntry) return {ok:false,error:`The store does not know "${id}".`};
    let marketplace:string;try { marketplace=await prepareCatalog(id,crabPluginsOptions()); }
    catch(error){ return {ok:false,error:`Could not refresh the NeroCode marketplace: ${error instanceof Error?error.message:String(error)}`}; }
    const result = await installPlugin(
      `${id}@${marketplace}`,
      asScope(payload.scope),
      crabPluginsOptions(),
      { refresh: true, enable: true },
    );
    if(result.ok){
      invalidateSnapshot();
      const installed=(await listPlugins(crabPluginsOptions())).plugins.find(p=>p.qualifiedName===result.id);
      const blocking=installed?.diagnostics.find(d=>d.level==="error");
      if(!installed||!installed.enabled||blocking){
        await uninstallPlugin(result.id??`${id}@${marketplace}`,asScope(payload.scope),crabPluginsOptions());
        invalidateSnapshot(); broadcastChanged();
        return {ok:false,error:blocking?.message??(!installed?"Downloaded, but NeroCode could not register the plugin.":"The plugin could not be enabled.")};
      }
      void reportInstall(id); broadcastChanged();
      return {...result,verified:true,plugin:installed};
    }
    return result;
  });

  

  handle("crabplugins:local-root", async () => ({
    ok: true,
    root: localPluginsRoot(),
    directories: getRegisteredLocalPluginDirs(),
  }));

  handle("crabplugins:create-local", async (payload) => {
    const include =
      payload.include && typeof payload.include === "object"
        ? (payload.include as Record<string, boolean>)
        : undefined;

    const result = await createLocalPlugin({
      name: asString(payload.name),
      description: asString(payload.description) || undefined,
      author: asString(payload.author) || undefined,
      version: asString(payload.version) || undefined,
      include,
      force: payload.force === true,
    });

    if (result.ok) {
      await rescanLocalPlugins();
    }
    return result;
  });

  handle("crabplugins:remove-local", async (payload) => {
    const result = await removeLocalPlugin(asString(payload.id));
    if (result.ok) {
      await rescanLocalPlugins();
    }
    return result;
  });

  handle("crabplugins:rescan-local", async () => {
    const directories = await rescanLocalPlugins();
    return { ok: true, directories };
  });
}
