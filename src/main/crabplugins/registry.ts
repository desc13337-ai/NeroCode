














import { basename, join } from "node:path";
import { stat } from "node:fs/promises";
import type {
  LoadedPlugin,
  MarketplaceEntrySource,
  PluginDiagnostic,
  PluginScope,
  PluginSessionSnapshot,
  PluginSourceRef,
  PluginUserConfigValue,
  RegisteredMarketplace,
  ResolvedDependency,
} from "./types";
import { emptyComponents, emptyTokenEstimate } from "./types";
import {
  formatPluginId,
  installedPluginsRoot,
  marketplaceCacheRoot,
  parsePluginId,
  pluginCacheRoot,
  projectSkillsDirs,
  userSkillsDirs,
} from "./paths";
import {
  ensureDir,
  isDirectory,
  listDirectories,
  removeDirectory,
} from "./fsutil";
import {
  detectMisplacedComponentDirs,
  diagnostic,
  readManifest,
} from "./manifest";
import {
  discoverAgents,
  discoverOutputStyles,
  discoverSkills,
  discoverThemes,
} from "./discovery";
import {
  discoverBinaries,
  discoverLspServers,
  discoverMcpServers,
  discoverMonitors,
  readPluginDefaultSettings,
} from "./configs";
import { discoverHooks } from "./hooks";
import { estimateComponentTokens, sumTokenEstimates } from "./tokens";
import { satisfies } from "./semver";
import {
  addKnownMarketplace,
  mergeEnabledPlugins,
  mergeKnownMarketplaces,
  mergePluginConfig,
  mergeSettingsObjects,
  readAllScopes,
  removeKnownMarketplace,
  removePluginEntry,
  setPluginEnabled,
  writePluginConfig,
} from "./scopes";
import type { ScopeSettings } from "./scopes";
import {
  describeEntrySource,
  fallbackMarketplaceName,
  findCatalogEntry,
  materializePlugin,
  materializeSource,
  readMarketplaceCatalog,
  slugForSpec,
} from "./marketplace";
import { parseSourceSpec } from "./git";

 
export const SKILLS_DIR_MARKETPLACE = "skills-dir";
 
export const DEV_DIR_MARKETPLACE = "plugin-dir";
 
export const PLUGIN_URL_MARKETPLACE = "plugin-url";

export interface EngineOptions {
   
  projectRoot: string | null;
   
  devPluginDirs?: string[];
   
  pluginUrls?: string[];
}

 
 
 







export async function loadPluginAt(
  root: string,
  source: PluginSourceRef,
  options: {
    scope?: PluginScope | null;
    enabled?: boolean;
    userConfigValues?: Record<string, PluginUserConfigValue>;
    marketplaceName?: string | null;
  } = {},
): Promise<LoadedPlugin> {
  const diagnostics: PluginDiagnostic[] = [];

  if (!(await isDirectory(root))) {
    const name = basename(root);
    return {
      name,
      qualifiedName: formatPluginId(name, options.marketplaceName ?? undefined),
      root,
      manifest: null,
      manifestPath: null,
      version: null,
      description: null,
      updatedAt: null,
      scope: options.scope ?? null,
      enabled: false,
      source,
      components: emptyComponents(),
      diagnostics: [
        diagnostic("error", `Plugin directory "${root}" does not exist.`, root),
      ],
      tokenEstimate: emptyTokenEstimate(),
      userConfigValues: {},
      pendingUserConfig: [],
      dependencies: [],
    };
  }

  const manifestResult = await readManifest(root);
  const updatedAt=await stat(manifestResult.manifestPath??root).then(x=>x.mtime.toISOString()).catch(()=>null);
  diagnostics.push(...manifestResult.diagnostics);
  diagnostics.push(...(await detectMisplacedComponentDirs(root)));

  const name = manifestResult.manifest?.name ?? basename(root);
  const manifest = manifestResult.manifest;

  if (!manifestResult.hasManifestFile) {
    diagnostics.push(
      diagnostic(
        "info",
        `No plugin.json found, so this plugin is identified by its folder name "${name}".`,
        root,
      ),
    );
  }

  const [
    skills,
    agents,
    outputStyles,
    themes,
    hooks,
    mcpServers,
    lspServers,
    monitors,
    binaries,
    defaults,
  ] = await Promise.all([
    discoverSkills(root, manifest, name),
    discoverAgents(root, manifest, name),
    discoverOutputStyles(root, manifest, name),
    discoverThemes(root, manifest, name),
    discoverHooks(root, manifest, name),
    discoverMcpServers(root, manifest, name),
    discoverLspServers(root, manifest, name),
    discoverMonitors(root, manifest, name),
    discoverBinaries(root),
    readPluginDefaultSettings(root),
  ]);

  diagnostics.push(
    ...skills.diagnostics,
    ...agents.diagnostics,
    ...outputStyles.diagnostics,
    ...themes.diagnostics,
    ...hooks.diagnostics,
    ...mcpServers.diagnostics,
    ...lspServers.diagnostics,
    ...monitors.diagnostics,
    ...defaults.diagnostics,
  );

  const components = {
    skills: skills.skills,
    agents: agents.agents,
    hooks: hooks.hooks,
    mcpServers: mcpServers.mcpServers,
    lspServers: lspServers.lspServers,
    monitors: monitors.monitors,
    outputStyles: outputStyles.outputStyles,
    themes: themes.themes,
    binDir: binaries.binDir,
    binaries: binaries.binaries,
    settings: defaults.settings,
  };

  const componentCount =
    components.skills.length +
    components.agents.length +
    components.hooks.length +
    components.mcpServers.length +
    components.lspServers.length +
    components.monitors.length +
    components.outputStyles.length +
    components.themes.length;

  if (componentCount === 0) {
    diagnostics.push(
      diagnostic(
        "warning",
        "This plugin contributes nothing yet. Add commands/, agents/, skills/, hooks/ or .mcp.json.",
        root,
      ),
    );
  }

  
  const userConfigValues = options.userConfigValues ?? {};
  const pendingUserConfig = Object.entries(manifest?.userConfig ?? {})
    .filter(
      ([key, field]) =>
        field.required === true &&
        userConfigValues[key] === undefined &&
        field.default === undefined,
    )
    .map(([key]) => key);

  return {
    name,
    qualifiedName: formatPluginId(name, options.marketplaceName ?? undefined),
    root,
    manifest,
    manifestPath: manifestResult.manifestPath,
    version: manifest?.version ?? null,
    description: manifest?.description ?? null,
    updatedAt,
    scope: options.scope ?? null,
    enabled: options.enabled ?? false,
    source,
    components,
    diagnostics,
    tokenEstimate: estimateComponentTokens(components),
    userConfigValues,
    pendingUserConfig,
    dependencies: [],
  };
}

 
 
 

 
function specFromStoredSource(source: MarketplaceEntrySource): string {
  if (typeof source === "string") return source;
  switch (source.source) {
    case "github":
      return source.ref ? `${source.repo}@${source.ref}` : source.repo;
    case "git":
      return source.url;
    case "url":
      return source.url;
    case "local":
      return source.path;
    default:
      return "";
  }
}

 
export function storedSourceForSpec(spec: string): MarketplaceEntrySource {
  const parsed = parseSourceSpec(spec);
  if (!parsed) return spec;
  switch (parsed.kind) {
    case "github":
      return parsed.ref
        ? { source: "github", repo: parsed.repo ?? spec, ref: parsed.ref }
        : { source: "github", repo: parsed.repo ?? spec };
    case "git":
      return { source: "git", url: parsed.url ?? spec };
    case "url":
      return { source: "url", url: parsed.url ?? spec };
    case "local":
      return { source: "local", path: parsed.path ?? spec };
    default:
      return spec;
  }
}

 
export async function listMarketplaces(
  options: EngineOptions,
): Promise<RegisteredMarketplace[]> {
  const scopes = await readAllScopes(options.projectRoot);
  const known = mergeKnownMarketplaces(scopes);
  const results: RegisteredMarketplace[] = [];

  for (const entry of known.values()) {
    const spec = specFromStoredSource(entry.source);
    const source = await materializeSource(spec, {
      baseDir: options.projectRoot ?? undefined,
    });
    if (!source.ok || !source.localPath) {
      results.push({
        name: entry.name,
        spec,
        kind: source.kind,
        localPath: join(marketplaceCacheRoot(), slugForSpec(spec)),
        scope: entry.scope,
        error: source.error,
      });
      continue;
    }
    const catalog = await readMarketplaceCatalog(source.localPath);
    results.push({
      name: catalog.catalog?.name ?? entry.name,
      spec,
      kind: source.kind,
      localPath: source.localPath,
      catalogPath: catalog.catalogPath ?? undefined,
      catalog: catalog.catalog ?? undefined,
      scope: entry.scope,
      error:
        catalog.catalog === null
          ? (catalog.diagnostics.find((item) => item.level === "error")?.message ??
            "Marketplace catalog could not be read.")
          : undefined,
    });
  }

  return results.sort((left, right) => left.name.localeCompare(right.name));
}






export async function addMarketplace(
  spec: string,
  scope: PluginScope,
  options: EngineOptions,
): Promise<{ ok: boolean; name?: string; error?: string }> {
  const source = await materializeSource(spec, {
    refresh: true,
    baseDir: options.projectRoot ?? undefined,
  });
  if (!source.ok || !source.localPath) {
    return { ok: false, error: source.error ?? "Could not fetch the marketplace." };
  }

  const catalog = await readMarketplaceCatalog(source.localPath);
  if (!catalog.catalog) {
    return {
      ok: false,
      error:
        catalog.diagnostics.find((item) => item.level === "error")?.message ??
        "The source has no .crab-plugin/marketplace.json.",
    };
  }

  const name = catalog.catalog.name || fallbackMarketplaceName(spec);
  const written = await addKnownMarketplace(
    name,
    storedSourceForSpec(spec),
    scope,
    options.projectRoot,
  );
  if (!written.ok) return { ok: false, error: written.error };
  return { ok: true, name };
}

 
export async function updateMarketplace(
  name: string,
  options: EngineOptions,
): Promise<{ ok: boolean; error?: string }> {
  const scopes = await readAllScopes(options.projectRoot);
  const known = mergeKnownMarketplaces(scopes);
  const entry = known.get(name);
  if (!entry) return { ok: false, error: `Marketplace "${name}" is not registered.` };

  const spec = specFromStoredSource(entry.source);
  const source = await materializeSource(spec, {
    refresh: true,
    baseDir: options.projectRoot ?? undefined,
  });
  if (!source.ok) return { ok: false, error: source.error };
  return { ok: true };
}

 
export async function removeMarketplace(
  name: string,
  scope: PluginScope,
  options: EngineOptions,
): Promise<{ ok: boolean; error?: string }> {
  const removed = await removeKnownMarketplace(name, scope, options.projectRoot);
  if (!removed.ok) return { ok: false, error: removed.error };
  await removeDirectory(join(installedPluginsRoot(), name));
  return { ok: true };
}

 
 
 

export interface InstallResult {
  ok: boolean;
  id?: string;
  pluginRoot?: string;
   
  pendingUserConfig?: string[];
  error?: string;
}








export async function installPlugin(
  id: string,
  scope: PluginScope,
  options: EngineOptions,
  installOptions: { refresh?: boolean; enable?: boolean } = {},
): Promise<InstallResult> {
  const { plugin: pluginName, marketplace } = parsePluginId(id);
  if (pluginName === "") return { ok: false, error: "Specify a plugin name." };

  const marketplaces = await listMarketplaces(options);
  const candidates = marketplaces.filter(
    (item) =>
      (marketplace === null || item.name === marketplace) &&
      findCatalogEntry(item.catalog, pluginName) !== null,
  );

  if (candidates.length === 0) {
    return {
      ok: false,
      error: marketplace
        ? `Marketplace "${marketplace}" does not offer a plugin named "${pluginName}".`
        : `No registered marketplace offers "${pluginName}". Add one first with a marketplace source.`,
    };
  }
  if (candidates.length > 1) {
    return {
      ok: false,
      error: `"${pluginName}" is offered by ${candidates
        .map((item) => item.name)
        .join(", ")}. Install it as ${pluginName}@${candidates[0].name}.`,
    };
  }

  const target = candidates[0];
  const entry = findCatalogEntry(target.catalog, pluginName);
  if (!entry) {
    return { ok: false, error: `"${pluginName}" is not in ${target.name}.` };
  }

  const destination = join(installedPluginsRoot(), target.name, entry.name);
  await ensureDir(join(installedPluginsRoot(), target.name));

  const materialized = await materializePlugin({
    entry,
    marketplaceName: target.name,
    marketplacePath: target.localPath,
    destination,
    refresh: installOptions.refresh ?? true,
  });
  if (!materialized.ok || !materialized.pluginRoot) {
    return { ok: false, error: materialized.error };
  }

  const pluginId = formatPluginId(entry.name, target.name);
  const loaded = await loadPluginAt(
    materialized.pluginRoot,
    { kind: "marketplace", marketplace: target.name, origin: target.spec },
    { scope, marketplaceName: target.name },
  );

  const blocking = loaded.diagnostics.filter((item) => item.level === "error");
  if (entry.strict === true && blocking.length > 0) {
    await removeDirectory(destination);
    return {
      ok: false,
      error: `"${entry.name}" is published in strict mode and failed validation: ${blocking[0].message}`,
    };
  }

  if (installOptions.enable !== false) {
    const enabled = await setPluginEnabled(
      pluginId,
      true,
      scope,
      options.projectRoot,
    );
    if (!enabled.ok) return { ok: false, error: enabled.error };
  }

  return {
    ok: true,
    id: pluginId,
    pluginRoot: materialized.pluginRoot,
    pendingUserConfig: loaded.pendingUserConfig,
  };
}

 
export async function uninstallPlugin(
  id: string,
  scope: PluginScope,
  options: EngineOptions,
): Promise<{ ok: boolean; error?: string }> {
  const { plugin, marketplace } = parsePluginId(id);
  const removed = await removePluginEntry(id, scope, options.projectRoot);
  if (!removed.ok) return { ok: false, error: removed.error };
  if (marketplace && marketplace !== SKILLS_DIR_MARKETPLACE) {
    await removeDirectory(join(installedPluginsRoot(), marketplace, plugin));
  }
  return { ok: true };
}

 
export async function updatePlugin(
  id: string,
  scope: PluginScope,
  options: EngineOptions,
): Promise<InstallResult> {
  const { marketplace } = parsePluginId(id);
  if (marketplace) {
    const refreshed = await updateMarketplace(marketplace, options);
    if (!refreshed.ok) return { ok: false, error: refreshed.error };
  }
  return await installPlugin(id, scope, options, { refresh: true, enable: false });
}

 
export async function setEnabled(
  id: string,
  enabled: boolean,
  scope: PluginScope,
  options: EngineOptions,
): Promise<{ ok: boolean; error?: string }> {
  const result = await setPluginEnabled(id, enabled, scope, options.projectRoot);
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}

 
export async function saveUserConfig(
  id: string,
  values: Record<string, PluginUserConfigValue>,
  scope: PluginScope,
  options: EngineOptions,
): Promise<{ ok: boolean; error?: string }> {
  const result = await writePluginConfig(id, values, scope, options.projectRoot);
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}

 
 
 

interface Candidate {
  root: string;
  name: string;
  id: string;
  source: PluginSourceRef;
  marketplaceName: string | null;
   
  defaultEnabled: boolean;
}

async function collectInstalledCandidates(): Promise<Candidate[]> {
  const root = installedPluginsRoot();
  const candidates: Candidate[] = [];
  for (const marketplaceName of await listDirectories(root)) {
    const marketplaceDir = join(root, marketplaceName);
    for (const pluginName of await listDirectories(marketplaceDir)) {
      candidates.push({
        root: join(marketplaceDir, pluginName),
        name: pluginName,
        id: formatPluginId(pluginName, marketplaceName),
        source: { kind: "marketplace", marketplace: marketplaceName },
        marketplaceName,
        defaultEnabled: false,
      });
    }
  }
  return candidates;
}

async function collectSkillsDirCandidates(
  projectRoot: string | null,
): Promise<Candidate[]> {
  const roots = [
    ...userSkillsDirs(),
    ...(projectRoot ? projectSkillsDirs(projectRoot) : []),
  ];
  const candidates: Candidate[] = [];
  const seen = new Set<string>();

  for (const skillsRoot of roots) {
    for (const name of await listDirectories(skillsRoot)) {
      if (seen.has(name)) continue;
      seen.add(name);
      candidates.push({
        root: join(skillsRoot, name),
        name,
        id: formatPluginId(name, SKILLS_DIR_MARKETPLACE),
        source: { kind: "skills-dir", origin: skillsRoot },
        marketplaceName: SKILLS_DIR_MARKETPLACE,
        
        defaultEnabled: true,
      });
    }
  }
  return candidates;
}

async function collectDevCandidates(
  directories: string[],
): Promise<Candidate[]> {
  const candidates: Candidate[] = [];
  for (const directory of directories) {
    if (!(await isDirectory(directory))) continue;
    const name = basename(directory);
    candidates.push({
      root: directory,
      name,
      id: formatPluginId(name, DEV_DIR_MARKETPLACE),
      source: { kind: "plugin-dir", origin: directory },
      marketplaceName: DEV_DIR_MARKETPLACE,
      defaultEnabled: true,
    });
  }
  return candidates;
}

async function collectUrlCandidates(urls: string[]): Promise<Candidate[]> {
  const candidates: Candidate[] = [];
  for (const url of urls) {
    const target = join(pluginCacheRoot(), slugForSpec(url));
    const source = await materializeSource(url, { targetDir: target });
    if (!source.ok || !source.localPath) continue;
    const name = basename(source.localPath);
    candidates.push({
      root: source.localPath,
      name,
      id: formatPluginId(name, PLUGIN_URL_MARKETPLACE),
      source: { kind: "plugin-url", origin: url },
      marketplaceName: PLUGIN_URL_MARKETPLACE,
      defaultEnabled: true,
    });
  }
  return candidates;
}

 
function resolveDependencies(plugins: LoadedPlugin[]): void {
  const byName = new Map<string, LoadedPlugin>();
  for (const plugin of plugins) {
    if (plugin.enabled) byName.set(plugin.name, plugin);
  }

  for (const plugin of plugins) {
    const declared = plugin.manifest?.dependencies ?? [];
    const resolved: ResolvedDependency[] = [];

    for (const dependency of declared) {
      const name = typeof dependency === "string" ? dependency : dependency.name;
      const range =
        typeof dependency === "string" ? undefined : dependency.version;
      const match = byName.get(name);

      if (!match) {
        resolved.push({
          name,
          range,
          satisfied: false,
          reason: `"${name}" is not installed or not enabled.`,
        });
        continue;
      }
      if (range && !satisfies(match.version ?? "0.0.0", range)) {
        resolved.push({
          name,
          range,
          satisfiedBy: match.version ?? undefined,
          satisfied: false,
          reason: `"${name}" is version ${match.version ?? "unknown"}, which does not satisfy ${range}.`,
        });
        continue;
      }
      resolved.push({
        name,
        range,
        satisfiedBy: match.version ?? undefined,
        satisfied: true,
      });
    }

    plugin.dependencies = resolved;
    for (const dependency of resolved) {
      if (!dependency.satisfied && plugin.enabled) {
        plugin.diagnostics.push(
          diagnostic(
            "error",
            `Unmet dependency: ${dependency.reason ?? dependency.name}`,
            plugin.manifestPath ?? plugin.root,
          ),
        );
      }
    }
  }
}





function orderByDependencies(plugins: LoadedPlugin[]): LoadedPlugin[] {
  const byName = new Map(plugins.map((plugin) => [plugin.name, plugin]));
  const ordered: LoadedPlugin[] = [];
  const state = new Map<string, "visiting" | "done">();

  const visit = (plugin: LoadedPlugin, trail: string[]): void => {
    const current = state.get(plugin.name);
    if (current === "done") return;
    if (current === "visiting") {
      plugin.diagnostics.push(
        diagnostic(
          "warning",
          `Dependency cycle detected: ${[...trail, plugin.name].join(" -> ")}.`,
          plugin.root,
        ),
      );
      return;
    }
    state.set(plugin.name, "visiting");
    for (const dependency of plugin.manifest?.dependencies ?? []) {
      const name = typeof dependency === "string" ? dependency : dependency.name;
      const next = byName.get(name);
      if (next) visit(next, [...trail, plugin.name]);
    }
    state.set(plugin.name, "done");
    ordered.push(plugin);
  };

  for (const plugin of plugins) visit(plugin, []);
  return ordered;
}

 
export async function listPlugins(
  options: EngineOptions,
): Promise<{ plugins: LoadedPlugin[]; scopes: ScopeSettings[] }> {
  const scopes = await readAllScopes(options.projectRoot);
  const enabledMap = mergeEnabledPlugins(scopes);

  const candidates = [
    ...(await collectInstalledCandidates()),
    ...(await collectSkillsDirCandidates(options.projectRoot)),
    ...(await collectDevCandidates(options.devPluginDirs ?? [])),
    ...(await collectUrlCandidates(options.pluginUrls ?? [])),
  ];

  const plugins: LoadedPlugin[] = [];
  for (const candidate of candidates) {
    const setting = enabledMap.get(candidate.id);
    const enabled = setting ? setting.enabled : candidate.defaultEnabled;
    const loaded = await loadPluginAt(candidate.root, candidate.source, {
      scope: setting?.scope ?? null,
      enabled,
      marketplaceName: candidate.marketplaceName,
      userConfigValues: mergePluginConfig(scopes, candidate.id),
    });

    
    loaded.qualifiedName = candidate.id;
    if (loaded.enabled && loaded.pendingUserConfig.length > 0) {
      loaded.diagnostics.push(
        diagnostic(
          "warning",
          `Waiting for configuration: ${loaded.pendingUserConfig.join(", ")}.`,
          loaded.manifestPath ?? loaded.root,
        ),
      );
    }
    plugins.push(loaded);
  }

  resolveDependencies(plugins);
  return { plugins: orderByDependencies(plugins), scopes };
}





export async function buildSnapshot(
  options: EngineOptions,
): Promise<PluginSessionSnapshot> {
  const { plugins, scopes } = await listPlugins(options);
  const snapshot: PluginSessionSnapshot = {
    plugins,
    skills: [],
    agents: [],
    hooks: [],
    mcpServers: [],
    lspServers: [],
    monitors: [],
    outputStyles: [],
    themes: [],
    pathEntries: [],
    settings: {},
    diagnostics: [],
    tokenEstimate: emptyTokenEstimate(),
    generatedAt: new Date().toISOString(),
  };

  const active = plugins.filter(
    (plugin) =>
      plugin.enabled &&
      plugin.pendingUserConfig.length === 0 &&
      plugin.dependencies.every((dependency) => dependency.satisfied),
  );

  for (const plugin of active) {
    snapshot.skills.push(...plugin.components.skills);
    snapshot.agents.push(...plugin.components.agents);
    snapshot.hooks.push(...plugin.components.hooks);
    snapshot.mcpServers.push(...plugin.components.mcpServers);
    snapshot.lspServers.push(...plugin.components.lspServers);
    snapshot.monitors.push(...plugin.components.monitors);
    snapshot.outputStyles.push(...plugin.components.outputStyles);
    snapshot.themes.push(...plugin.components.themes);
    if (plugin.components.binDir) snapshot.pathEntries.push(plugin.components.binDir);
    if (plugin.components.settings) {
      
      snapshot.settings = mergeSettingsObjects(
        plugin.components.settings,
        snapshot.settings,
      );
    }
  }

  
  for (const scope of scopes) {
    snapshot.settings = mergeSettingsObjects(
      snapshot.settings,
      scope.data as Record<string, unknown>,
    );
  }

  for (const plugin of plugins) {
    for (const item of plugin.diagnostics) {
      snapshot.diagnostics.push({
        ...item,
        message: `${plugin.qualifiedName}: ${item.message}`,
      });
    }
  }

  snapshot.tokenEstimate = sumTokenEstimates(
    active.map((plugin) => plugin.tokenEstimate),
  );

  return snapshot;
}

 
 
 

let cachedSnapshot: { key: string; snapshot: PluginSessionSnapshot } | null = null;

function cacheKey(options: EngineOptions): string {
  return JSON.stringify({
    projectRoot: options.projectRoot,
    devPluginDirs: [...(options.devPluginDirs ?? [])].sort(),
    pluginUrls: [...(options.pluginUrls ?? [])].sort(),
  });
}





export async function getSnapshot(
  options: EngineOptions,
): Promise<PluginSessionSnapshot> {
  const key = cacheKey(options);
  if (cachedSnapshot && cachedSnapshot.key === key) return cachedSnapshot.snapshot;
  const snapshot = await buildSnapshot(options);
  cachedSnapshot = { key, snapshot };
  return snapshot;
}

 
export function invalidateSnapshot(): void {
  cachedSnapshot = null;
}

 
export async function getPlugin(
  id: string,
  options: EngineOptions,
): Promise<LoadedPlugin | null> {
  const { plugins } = await listPlugins(options);
  return (
    plugins.find((plugin) => plugin.qualifiedName === id) ??
    plugins.find((plugin) => plugin.name === parsePluginId(id).plugin) ??
    null
  );
}

 
export function describeInstallSource(
  marketplaceName: string,
  entryName: string,
  source: MarketplaceEntrySource | undefined,
): string {
  const described = describeEntrySource({ name: entryName, source });
  return described.relative
    ? `${marketplaceName} (${described.subpath})`
    : described.spec;
}
