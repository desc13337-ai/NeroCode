
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useI18n } from "../i18n";
import type { Lang } from "../i18n/translations";
import { pluginMetadataCopy } from "../components/plugins/pluginMetadataI18n";
import {
  descriptionForSelectedLanguage,
  resolveSelectedPluginLocale,
} from "../components/plugins/pluginLocale";
import type {
  PluginState,
  PluginView,
  PluginViewLocation,
} from "../../../shared/pluginTypes";

 
export const LOCAL_MARKETPLACE = "plugin-dir";

const PLUGIN_VIEW_LOCATIONS: readonly PluginViewLocation[] = [
  "sidebar",
  "titlebar",
  "editorHeader",
  "chatPanel",
  "filesPanel",
  "searchPanel",
  "browserPanel",
  "panel",
  "statusbar",
];

 
export interface PluginSkillEntry {
  qualifiedName: string;
  name: string;
  description: string;
  origin: "root" | "skills" | "commands";
  argumentHint?: string;
}

 
export interface InstalledPlugin {
  id: string;
  name: string;
  displayName: string;
  author: string;
  marketplace: string;
  version: string | null;
  description: string | null;
  updatedAt: string | null;
  enabled: boolean;
  local: boolean;
  root: string;
  scope: string | null;
  pendingUserConfig: string[];
  dependencies: {
    name: string;
    range?: string;
    satisfied: boolean;
    reason?: string;
  }[];
  diagnostics: { level: string; message: string }[];
  commands: PluginSkillEntry[];
  skills: PluginSkillEntry[];
  agents: { name: string; description: string }[];
  hooks: number;
  mcpServers: string[];
  lspServers: string[];
  tokenEstimate: number;
}

 
export interface StorePlugin {
  id: string;
  name: string;
  displayName: string;
  version: string;
  description: string;
  author: string;
  category: string;
  source: string;
  repo: string;
  repoUrl: string;
  homepage?: string | null;
  license?: string | null;
  keywords?: string[];
  components?: Record<string, number | boolean>;
  installs?: number;
  updatedAt?: string;
  installId: string;
  localizations?: Record<
    string,
    { displayName?: string; description?: string }
  >;
}

export interface StoreSearchResult {
  plugins: StorePlugin[];
  categories: string[];
  error?: string;
}

export interface ActivePluginCommand {
  id: string;
  title: string;
  description: string;
  category: string;
  pluginId: string;
  pluginName: string;
  kind: "command" | "skill";
}

export interface PluginActionResult {
  ok: boolean;
  verified?: boolean;
  error?: string;
  id?: string;
  root?: string;
  files?: string[];
  pendingUserConfig?: string[];
}

export interface ActivePluginView {
  pluginId: string;
  pluginPath: string;
  view: PluginView;
}

export type ActivePluginViewsByLocation = Partial<
  Record<PluginViewLocation, ActivePluginView[]>
>;

interface RawSkill {
  qualifiedName?: string;
  name?: string;
  description?: string;
  origin?: string;
  argumentHint?: string;
}

interface RawLocalizedDescription {
  description?: string;
}

interface RawLocale {
  displayName?: string;
  description?: string;
  commands?: Record<string, string | RawLocalizedDescription>;
  skills?: Record<string, string | RawLocalizedDescription>;
}

interface RawManifest {
  displayName?: string;
  description?: string;
  author?: string | { name?: string };
  localizations?: Record<string, RawLocale>;
}

interface RawPlugin {
  qualifiedName?: string;
  name?: string;
  version?: string | null;
  description?: string | null;
  updatedAt?: string | null;
  manifest?: RawManifest | null;
  enabled?: boolean;
  root?: string;
  scope?: string | null;
  pendingUserConfig?: string[];
  dependencies?: {
    name?: string;
    range?: string;
    satisfied?: boolean;
    reason?: string;
  }[];
  diagnostics?: { level?: string; message?: string }[];
  tokenEstimate?: { total?: number };
  source?: { kind?: string };
  components?: {
    skills?: RawSkill[];
    agents?: { name?: string; description?: string }[];
    hooks?: unknown[];
    mcpServers?: { name?: string; qualifiedName?:string }[];
    lspServers?: { name?: string }[];
  };
}

function localizedEntryDescription(
  table: RawLocale["commands"] | RawLocale["skills"],
  skill: RawSkill,
): string | undefined {
  const qualifiedName = skill.qualifiedName?.trim() ?? "";
  const relativeName = qualifiedName.includes(":")
    ? qualifiedName.slice(qualifiedName.indexOf(":") + 1)
    : qualifiedName;
  const candidates = [
    qualifiedName,
    relativeName,
    relativeName.replace(/:/g, "/"),
    skill.name?.trim() ?? "",
    qualifiedName ? `/${qualifiedName}` : "",
    relativeName ? `/${relativeName}` : "",
  ].filter(Boolean);

  for (const candidate of new Set(candidates)) {
    const value = table?.[candidate];
    const description = typeof value === "string" ? value : value?.description;
    if (typeof description === "string" && description.trim()) {
      return description.trim();
    }
  }
  return undefined;
}

function toEntry(
  skill: RawSkill,
  locale: RawLocale | undefined,
  englishLocale: RawLocale | undefined,
  lang: Lang,
  missingDescription: string,
): PluginSkillEntry {
  const origin =
    skill.origin === "commands" || skill.origin === "skills"
      ? skill.origin
      : "root";
  const table = origin === "commands" ? locale?.commands : locale?.skills;
  const englishTable =
    origin === "commands" ? englishLocale?.commands : englishLocale?.skills;
  return {
    qualifiedName: skill.qualifiedName ?? skill.name ?? "",
    name: skill.name ?? "",
    description:
      descriptionForSelectedLanguage(
        localizedEntryDescription(table, skill) ??
          localizedEntryDescription(englishTable, skill),
        skill.description,
        lang,
      ) || missingDescription,
    origin,
    argumentHint: skill.argumentHint,
  };
}

function mapPlugin(raw: RawPlugin, lang: Lang): InstalledPlugin {
  const id = raw.qualifiedName ?? raw.name ?? "";
  const marketplace = id.includes("@") ? id.slice(id.lastIndexOf("@") + 1) : "";
  const locale = resolveSelectedPluginLocale(raw.manifest?.localizations, lang);
  const englishLocale = resolveSelectedPluginLocale(
    raw.manifest?.localizations,
    "en",
  );
  const missingDescription = pluginMetadataCopy(lang).noDescription;
  const localizedDisplayName =
    typeof locale?.displayName === "string" ? locale.displayName.trim() : "";
  const localizedDescription =
    typeof locale?.description === "string" ? locale.description.trim() : "";
  const entries = (raw.components?.skills ?? []).map((entry) =>
    toEntry(entry, locale, englishLocale, lang, missingDescription),
  );
  const author = raw.manifest?.author;
  return {
    id,
    name: raw.name ?? id,
    displayName:
      localizedDisplayName || raw.manifest?.displayName || raw.name || id,
    author: typeof author === "string" ? author : (author?.name ?? ""),
    marketplace,
    version: raw.version ?? null,
    description:
      descriptionForSelectedLanguage(
        localizedDescription,
        raw.manifest?.description ?? raw.description,
        lang,
        raw.manifest?.localizations,
      ) || missingDescription,
    updatedAt: raw.updatedAt ?? null,
    enabled: raw.enabled === true,
    local: marketplace === LOCAL_MARKETPLACE,
    root: raw.root ?? "",
    scope: raw.scope ?? null,
    pendingUserConfig: raw.pendingUserConfig ?? [],
    dependencies: (raw.dependencies ?? []).map((dependency) => ({
      name: dependency.name ?? "",
      range: dependency.range,
      satisfied: dependency.satisfied === true,
      reason: dependency.reason,
    })),
    diagnostics: (raw.diagnostics ?? []).map((diagnostic) => ({
      level: diagnostic.level ?? "info",
      message: diagnostic.message ?? "",
    })),
    commands: entries.filter((entry) => entry.origin === "commands"),
    skills: entries.filter((entry) => entry.origin !== "commands"),
    agents: (raw.components?.agents ?? []).map((agent) => ({
      name: agent.name ?? "",
      description: agent.description ?? "",
    })),
    hooks: raw.components?.hooks?.length ?? 0,
    mcpServers: (raw.components?.mcpServers ?? []).map(
      (server) => server.qualifiedName ?? server.name ?? "",
    ),
    lspServers: (raw.components?.lspServers ?? []).map(
      (server) => server.name ?? "",
    ),
    tokenEstimate: raw.tokenEstimate?.total ?? 0,
  };
}

interface PluginContextValue {
  plugins: InstalledPlugin[];
  loading: boolean;
  storeUrl: string;
  localRoot: string;
  activeCommands: ActivePluginCommand[];
  activePluginViewsByLocation: ActivePluginViewsByLocation;
  reloadNonce: number;
  pluginDebugMode: boolean;
  refreshPlugins: () => Promise<void>;
  setPluginEnabled: (
    id: string,
    enabled: boolean,
  ) => Promise<PluginActionResult>;
  updatePlugin: (id: string) => Promise<PluginActionResult>;
  uninstallPlugin: (plugin: InstalledPlugin) => Promise<PluginActionResult>;
  searchStore: (filters?: {
    query?: string;
    category?: string;
    source?: string;
  }) => Promise<StoreSearchResult>;
  installFromStore: (id: string) => Promise<PluginActionResult>;
  installFromSpec: (spec: string) => Promise<PluginActionResult>;
  createLocalPlugin: (options: {
    name: string;
    description?: string;
    author?: string;
    include?: Record<string, boolean>;
    force?: boolean;
  }) => Promise<PluginActionResult>;
  openPluginFolder: (plugin: InstalledPlugin) => void;
}

const PluginContext = createContext<PluginContextValue | null>(null);

export const PluginProvider: React.FC<{
  children: React.ReactNode;
  workspaceRoot?: string;
}> = ({ children, workspaceRoot }) => {
  const { lang } = useI18n();
  const [plugins, setPlugins] = useState<InstalledPlugin[]>([]);
  const [loading, setLoading] = useState(true);
  const [storeUrl, setStoreUrl] = useState("");
  const [localRoot, setLocalRoot] = useState("");
  const [viewPlugins, setViewPlugins] = useState<PluginState[]>([]);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [pluginDebugMode, setPluginDebugMode] = useState(false);

  const api = window.api?.crabplugins;
  const viewApi = window.api?.plugins;

  const refreshPlugins = useCallback(async () => {
    if (!api) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const result = (await api.list()) as {
        ok?: boolean;
        plugins?: RawPlugin[];
      };
      
      
      setPlugins(
        (result?.plugins ?? [])
          .filter((plugin) => plugin.source?.kind !== "skills-dir")
          .map((plugin) => mapPlugin(plugin, lang)),
      );
    } catch (error) {
      console.error("Failed to load plugins:", error);
    } finally {
      setLoading(false);
    }
  }, [api, lang]);

  
  useEffect(() => {
    if (!api) return;
    void api.setProjectRoot(workspaceRoot ?? null).then(() => refreshPlugins());
  }, [api, workspaceRoot, refreshPlugins]);

  useEffect(() => {
    if (!api) return;
    void (async () => {
      const local = (await api.localRoot()) as { root?: string };
      setLocalRoot(local?.root ?? "");
    })();
  }, [api]);

  const refreshPluginViews = useCallback(async () => {
    if (!viewApi) {
      setViewPlugins([]);
      return;
    }
    try {
      const result = await viewApi.list(workspaceRoot);
      setViewPlugins(Array.isArray(result) ? result : []);
      setReloadNonce((nonce) => nonce + 1);
    } catch (error) {
      console.error("Failed to load plugin views:", error);
      setViewPlugins([]);
    }
  }, [viewApi, workspaceRoot]);

  useEffect(() => {
    void refreshPluginViews();
  }, [refreshPluginViews]);

  useEffect(() => {
    if (!viewApi?.onChanged) return undefined;
    return viewApi.onChanged(() => void refreshPluginViews());
  }, [viewApi, refreshPluginViews]);

  useEffect(() => {
    let active = true;
    const applySettings = (settings: unknown): void => {
      if (!active || !settings || typeof settings !== "object") return;
      const value = (settings as { pluginDebugMode?: unknown }).pluginDebugMode;
      setPluginDebugMode(value === true);
    };

    void window.api.settings
      .getGeneral()
      .then(applySettings)
      .catch((error) =>
        console.error("Failed to load plugin settings:", error),
      );
    const unsubscribe = window.api.settings.onSettingsChanged(applySettings);

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  
  useEffect(() => {
    if (!api?.onChanged) return undefined;
    return api.onChanged(() => void refreshPlugins());
  }, [api, refreshPlugins]);

  const setPluginEnabled = useCallback(
    async (id: string, enabled: boolean) => {
      const result = (await api?.setEnabled(id, enabled)) as PluginActionResult;
      await refreshPlugins();
      return result ?? { ok: false, error: "Plugin API unavailable" };
    },
    [api, refreshPlugins],
  );

  const updatePlugin = useCallback(
    async (id: string) => {
      const result = (await api?.update(id)) as PluginActionResult;
      await refreshPlugins();
      return result ?? { ok: false, error: "Plugin API unavailable" };
    },
    [api, refreshPlugins],
  );

  const uninstallPlugin = useCallback(
    async (plugin: InstalledPlugin) => {
      const result = (
        plugin.local
          ? await api?.removeLocal(plugin.name)
          : await api?.uninstall(plugin.id)
      ) as PluginActionResult;
      await refreshPlugins();
      return result ?? { ok: false, error: "Plugin API unavailable" };
    },
    [api, refreshPlugins],
  );

  const searchStore = useCallback(
    async (filters?: {
      query?: string;
      category?: string;
      source?: string;
    }) => {
      const result = (await api?.storeList(filters)) as {
        plugins?: StorePlugin[];
        categories?: string[];
        storeUrl?: string;
        error?: string;
      };
      if (result?.storeUrl) setStoreUrl(result.storeUrl);
      return {
        plugins: result?.plugins ?? [],
        categories: result?.categories ?? [],
        error: result?.error,
      };
    },
    [api],
  );

  const installFromStore = useCallback(
    async (id: string) => {
      const result = (await api?.storeInstall(id)) as PluginActionResult;
      await refreshPlugins();
      return result ?? { ok: false, error: "Plugin API unavailable" };
    },
    [api, refreshPlugins],
  );

  



  const installFromSpec = useCallback(
    async (spec: string) => {
      const trimmed = spec.trim();
      if (!trimmed)
        return { ok: false, error: "Enter a repository or plugin id." };

      if (trimmed.includes("@")) {
        const result = (await api?.install(trimmed)) as PluginActionResult;
        await refreshPlugins();
        return result ?? { ok: false, error: "Plugin API unavailable" };
      }

      
      const added = (await api?.addMarketplace(trimmed)) as {
        ok?: boolean;
        error?: string;
        marketplace?: { name?: string; plugins?: { name?: string }[] };
      };
      if (!added?.ok) {
        return {
          ok: false,
          error: added?.error ?? "Could not read that source.",
        };
      }
      const marketplaceName = added.marketplace?.name ?? "";
      const first = added.marketplace?.plugins?.[0]?.name ?? "";
      if (!marketplaceName || !first) {
        await refreshPlugins();
        return { ok: true };
      }
      const installed = (await api?.install(
        `${first}@${marketplaceName}`,
      )) as PluginActionResult;
      await refreshPlugins();
      return installed ?? { ok: false, error: "Plugin API unavailable" };
    },
    [api, refreshPlugins],
  );

  const createLocalPlugin = useCallback(
    async (options: {
      name: string;
      description?: string;
      author?: string;
      include?: Record<string, boolean>;
      force?: boolean;
    }) => {
      const result = (await api?.createLocal(options)) as PluginActionResult;
      await refreshPlugins();
      return result ?? { ok: false, error: "Plugin API unavailable" };
    },
    [api, refreshPlugins],
  );

  const openPluginFolder = useCallback((plugin: InstalledPlugin) => {
    if (plugin.root) void window.api?.fs?.revealInFinder(plugin.root);
  }, []);

  const activeCommands = useMemo<ActivePluginCommand[]>(() => {
    const list: ActivePluginCommand[] = [];
    for (const plugin of plugins) {
      const runnable =
        plugin.enabled &&
        plugin.pendingUserConfig.length === 0 &&
        plugin.dependencies.every((dependency) => dependency.satisfied);
      if (!runnable) continue;
      const entries = [
        ...plugin.commands.map((entry) => ({
          entry,
          kind: "command" as const,
        })),
        ...plugin.skills.map((entry) => ({ entry, kind: "skill" as const })),
      ];
      for (const { entry, kind } of entries) {
        list.push({
          id: entry.qualifiedName,
          title: `/${entry.qualifiedName}`,
          description: entry.description,
          category: plugin.name,
          pluginId: plugin.id,
          pluginName: plugin.name,
          kind,
        });
      }
    }
    return list;
  }, [plugins]);

  const activePluginViewsByLocation =
    useMemo<ActivePluginViewsByLocation>(() => {
      const grouped: ActivePluginViewsByLocation = {};
      for (const plugin of viewPlugins) {
        if (plugin.status !== "active") continue;
        const views = plugin.manifest.contributes?.views;
        if (!views) continue;

        for (const location of PLUGIN_VIEW_LOCATIONS) {
          const entries = views[location] ?? [];
          if (entries.length === 0) continue;
          const bucket = grouped[location] ?? [];
          bucket.push(
            ...entries.map((view) => ({
              pluginId: plugin.id,
              pluginPath: plugin.path,
              view,
            })),
          );
          grouped[location] = bucket;
        }
      }
      return grouped;
    }, [viewPlugins]);

  const value: PluginContextValue = {
    plugins,
    loading,
    storeUrl,
    localRoot,
    activeCommands,
    activePluginViewsByLocation,
    reloadNonce,
    pluginDebugMode,
    refreshPlugins,
    setPluginEnabled,
    updatePlugin,
    uninstallPlugin,
    searchStore,
    installFromStore,
    installFromSpec,
    createLocalPlugin,
    openPluginFolder,
  };

  return (
    <PluginContext.Provider value={value}>{children}</PluginContext.Provider>
  );
};

export const usePlugins = (): PluginContextValue => {
  const ctx = useContext(PluginContext);
  if (!ctx) {
    throw new Error("usePlugins must be used within a PluginProvider");
  }
  return ctx;
};
