import {community,stageCommunity} from "./community";
import { app } from "electron";
import { join } from "node:path";
import { readFileSync } from "node:fs";

import {
  addMarketplace,
  listMarketplaces,
  updateMarketplace,
} from "./crabplugins/registry";
import type { EngineOptions } from "./crabplugins/registry";

const DEFAULT_STORE_HOST = "crabcode-pl-store-three.vercel.app";
const DEFAULT_STORE_URL = ["https:", "", DEFAULT_STORE_HOST].join("/");

export const STORE_MARKETPLACE_NAME = "crabcode";

const catalogRoot = join(
  app.isPackaged ? process.resourcesPath : app.getAppPath(),
  "resources",
  "nero-market",
);
type Entry = {
  name: string;
  displayName: string;
  description: string;
  version: string;
  ru: string;
};
const catalog = JSON.parse(
  readFileSync(join(catalogRoot, ".crab-plugin", "marketplace.json"), "utf8"),
) as { plugins: Entry[] };
const builtins: StorePlugin[] = catalog.plugins.map((p) => ({
  id: p.name,
  name: p.name,
  displayName: p.displayName,
  version: p.version,
  description: p.description,
  author: "NeroCode",
  category: "Development",
  source: "crabcode",
  repo: "",
  repoUrl: "",
  installId: p.name + "@nerocode",
  components: { commands: 1 },
  localizations: { ru: { description: p.ru, displayName: p.displayName } },
}));
export async function prepareCatalog(id: string, options: EngineOptions) {
  if(id.startsWith("gh-")){
    const root=await stageCommunity(id,join(app.getPath("userData"),"community"));
    const added=await addMarketplace(root,"user",options);
    if(!added.ok)throw Error(added.error);
    return id;
  }
  if (builtins.some((p) => p.name === id)) {
    const added = await addMarketplace(catalogRoot, "user", options);
    if (!added.ok) throw Error(added.error);
    return "nerocode";
  }
  await ensureStoreMarketplace(options);
  return STORE_MARKETPLACE_NAME;
}
const REQUEST_TIMEOUT_MS = 15_000;

export interface StorePluginLocalization {
  displayName?: string;
  description?: string;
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
  ref?: string | null;
  subpath?: string | null;
  homepage?: string | null;
  license?: string | null;
  keywords?: string[];
  components?: Record<string, number | boolean>;
  installs?: number;
  updatedAt?: string;

  installId: string;
  localizations?: Record<string, StorePluginLocalization>;
}

export function storeBaseUrl(): string {
  const configured = process.env["CRAB_PLUGIN_STORE_URL"]?.trim();
  return (
    configured && configured !== "" ? configured : DEFAULT_STORE_URL
  ).replace(/\/+$/, "");
}

export function storeCatalogUrl(): string {
  return `${storeBaseUrl()}/marketplace.zip`;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${storeBaseUrl()}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { Accept: "application/json", ...(init?.headers ?? {}) },
    });
    if (!response.ok) {
      throw new Error(`The store answered with ${response.status}.`);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeStoreLocalizations(
  value: unknown,
): Record<string, StorePluginLocalization> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const result: Record<string, StorePluginLocalization> = {};
  for (const [locale, rawLocale] of Object.entries(value)) {
    if (
      !rawLocale ||
      typeof rawLocale !== "object" ||
      Array.isArray(rawLocale)
    ) {
      continue;
    }
    const record = rawLocale as Record<string, unknown>;
    const displayName =
      typeof record["displayName"] === "string"
        ? record["displayName"].trim()
        : typeof record["display_name"] === "string"
          ? record["display_name"].trim()
          : "";
    const description =
      typeof record["description"] === "string"
        ? record["description"].trim()
        : "";
    if (displayName || description) {
      result[locale] = {
        ...(displayName ? { displayName } : {}),
        ...(description ? { description } : {}),
      };
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function toStorePlugin(raw: Record<string, unknown>): StorePlugin {
  const name = String(raw["name"] ?? raw["id"] ?? "");
  return {
    id: String(raw["id"] ?? name),
    name,
    displayName: String(raw["displayName"] ?? raw["display_name"] ?? name),
    version: String(raw["version"] ?? "0.0.0"),
    description: String(raw["description"] ?? ""),
    author: String(raw["author"] ?? ""),
    category: String(raw["category"] ?? "General"),
    source: String(raw["source"] ?? "community"),
    repo: String(raw["repo"] ?? ""),
    repoUrl: String(raw["repoUrl"] ?? raw["repo_url"] ?? ""),
    ref: (raw["ref"] ?? raw["git_ref"] ?? null) as string | null,
    subpath: (raw["subpath"] ?? null) as string | null,
    homepage: (raw["homepage"] ?? null) as string | null,
    license: (raw["license"] ?? null) as string | null,
    keywords: Array.isArray(raw["keywords"])
      ? (raw["keywords"] as string[])
      : [],
    components: (raw["components"] ?? {}) as Record<string, number | boolean>,
    installs: Number(raw["installs"] ?? 0),
    updatedAt: (raw["updatedAt"] ?? raw["updated_at"] ?? undefined) as
      string | undefined,
    installId: String(raw["installId"] ?? `${name}@${STORE_MARKETPLACE_NAME}`),
    localizations: normalizeStoreLocalizations(
      raw["localizations"] ?? raw["translations"] ?? raw["i18n"],
    ),
  };
}

export interface StoreListResult {
  plugins: StorePlugin[];
  categories: string[];
  error?: string;
}

export async function listStorePlugins(params?: {
  query?: string;
  category?: string;
  source?: string;
}): Promise<StoreListResult> {
  const local = builtins.filter(
    (p) =>
      (!params?.query ||
        [p.name, p.displayName, p.description, p.localizations?.ru?.description]
          .join(" ")
          .toLowerCase()
          .includes(params.query.toLowerCase())) &&
      (!params?.category ||
        params.category === "all" ||
        params.category === p.category),
  );
  if (params?.source === "crabcode" || params?.source === "nerocode")
    return { plugins: local, categories: ["Development"] };
  const bundled = params?.source === "community" ? [] : local;
  try {
    const remote=(await community()).map(e=>e.plugin);
    const plugins=remote.filter(p=>
      (!params?.query || [p.name,p.displayName,p.author,p.description].join(" ").toLowerCase().includes(params.query.toLowerCase())) &&
      (!params?.category || params.category==="all" || params.category===p.category));
    return {plugins:[...bundled,...plugins],categories:[...new Set([...bundled,...remote].map(p=>p.category))]};
  } catch (error) {
    return {
      plugins: bundled,
      categories: ["Development"],
      error: bundled.length
        ? undefined
        : error instanceof Error
          ? error.message
          : String(error),
    };
  }
}

export async function getStorePlugin(id: string): Promise<StorePlugin | null> {
  if(id.startsWith("gh-"))return (await community()).find(e=>e.plugin.name===id)?.plugin??null;
  const local = builtins.find((p) => p.name === id);
  if (local) return local;
  try {
    const payload = await requestJson<Record<string, unknown>>(
      `/api/v1/plugins/${encodeURIComponent(id)}`,
    );
    return toStorePlugin(payload);
  } catch {
    return null;
  }
}

export async function reportInstall(id: string): Promise<void> {
  if (id.startsWith("gh-") || builtins.some((p) => p.name === id)) return;
  try {
    await requestJson(`/api/v1/plugins/${encodeURIComponent(id)}/installs`, {
      method: "POST",
    });
  } catch {}
}

let ensuring: Promise<void> | null = null;

export async function ensureStoreMarketplace(
  options: EngineOptions,
): Promise<void> {
  if (!ensuring) {
    ensuring = (async () => {
      try {
        const marketplaces = await listMarketplaces(options);
        const known = marketplaces.some(
          (marketplace) => marketplace.name === STORE_MARKETPLACE_NAME,
        );
        if (known) {
          const updated = await updateMarketplace(
            STORE_MARKETPLACE_NAME,
            options,
          );
          if (!updated.ok) {
            throw new Error(
              updated.error ?? "Could not refresh the store marketplace.",
            );
          }
          return;
        }
        const added = await addMarketplace(storeCatalogUrl(), "user", options);
        if (!added.ok) {
          throw new Error(
            added.error ?? "Could not register the store marketplace.",
          );
        }
      } catch (error) {
        console.warn(
          "[plugin-store] could not register the store marketplace:",
          error,
        );
        throw error;
      }
    })().finally(() => {
      ensuring = null;
    });
  }
  await ensuring;
}

export function resetStoreMarketplaceCheck(): void {
  ensuring = null;
}
