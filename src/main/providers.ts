import { ipcMain, safeStorage } from "electron";
import { handleIpc } from "./ipcHelper";
import Store from "electron-store";
import { contextWindowForModel } from "../shared/contextUsage.ts";
import { OPENCODE_FREE_MODELS } from "../shared/opencodeFreeModels";
import { createOpenCodeHeaders } from "./opencodeHeaders";
import {
  startKiroDeviceAuth,
  pollKiroDeviceToken,
  refreshKiroToken,
  autoImportKiroToken,
  importKiroRefreshToken,
  fetchKiroAvailableModels,
} from "./kiroAuth";

export type ProviderApi = "openai" | "anthropic" | "gemini" | "custom" | "kiro";

export interface StoredModel {
  id: string;
  label: string;
  contextWindow?: number;
}

export interface ProviderConfig {
  id: string;
  catalogId: string;
  name: string;
  api: ProviderApi;
  baseUrl: string;
  apiKeyEnc?: string;
  refreshTokenEnc?: string;
  expiresAt?: number;
  models: StoredModel[];
  disabledModels?: string[];
  providerData?: Record<string, unknown>;
}

export interface ProviderState {
  providers: ProviderConfig[];
  activeId: string | null;
  activeModel: string | null;
}

function normalizeStoredModel(model: StoredModel): StoredModel {
  return {
    ...model,
    contextWindow: contextWindowForModel(model.id, model.contextWindow),
  };
}

function selectAntigravityModels(models: StoredModel[]): StoredModel[] {
  const normalized = (value: string): string =>
    value
      .toLowerCase()
      .replace(/[()_\-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const byMatch = (key: string): StoredModel[] =>
    models.filter(
      (model) =>
        normalized(model.label) === key || normalized(model.id) === key,
    );

  const highModelDefs = [
    {
      id: "gemini-3.7-flash-high",
      label: "Gemini 3.7 Flash (High)",
      keys: ["gemini 3.7 flash high", "gemini 3.7 flash"],
    },
    {
      id: "gemini-3.6-flash-high",
      label: "Gemini 3.6 Flash (High)",
      keys: ["gemini 3.6 flash high", "gemini 3.6 flash"],
    },
    {
      id: "gemini-3.5-flash-high",
      label: "Gemini 3.5 Flash (High)",
      keys: ["gemini 3.5 flash high", "gemini 3.5 flash"],
    },
    {
      id: "gemini-3-flash-agent",
      label: "Gemini 3.5 Flash (High)",
      keys: ["gemini 3 flash agent"],
    },
    {
      id: "gemini-pro-agent",
      label: "Gemini 3.1 Pro (High)",
      keys: ["gemini pro agent", "gemini 3.1 pro high"],
    },
    {
      id: "claude-sonnet-4-6",
      label: "Claude Sonnet 4.6 (Thinking)",
      keys: ["claude sonnet 4 6", "claude sonnet 4 6 thinking"],
    },
    {
      id: "claude-opus-4-6-thinking",
      label: "Claude Opus 4.6 (Thinking)",
      keys: ["claude opus 4 6 thinking", "claude opus 4 6"],
    },
  ];

  const seen = new Set<string>();
  const result: StoredModel[] = [];

  for (const def of highModelDefs) {
    let found: StoredModel | undefined = undefined;
    for (const key of def.keys) {
      const candidates = byMatch(key);
      if (candidates.length > 0) {
        found = candidates[0];
        break;
      }
    }
    const modelToUse = found ?? { id: def.id, label: def.label };
    if (!seen.has(modelToUse.id)) {
      seen.add(modelToUse.id);
      result.push(normalizeStoredModel({ ...modelToUse, label: def.label }));
    }
  }

  return result;
}

const DEFAULT_OPENCODE_PROVIDER: ProviderConfig = {
  id: "opencode-free-default",
  catalogId: "opencode",
  name: "OpenCode Free",
  api: "openai",
  baseUrl: "https://opencode.ai/zen/v1",
  models: OPENCODE_FREE_MODELS.map((model) => ({ ...model })),
};

const DEFAULTS: ProviderState = {
  providers: [DEFAULT_OPENCODE_PROVIDER],
  activeId: "opencode-free-default",
  activeModel: OPENCODE_FREE_MODELS[0].id,
};

const store = new Store<{ providers: ProviderState }>({
  name: "sreda-providers",
  defaults: { providers: DEFAULTS },
});

let cached: ProviderState = { ...DEFAULTS, ...store.get("providers") };

const existingOpencode = cached.providers.find(
  (p) => p.catalogId === "opencode" || p.id === "opencode-free-default",
);
if (existingOpencode) {
  existingOpencode.models =
    DEFAULT_OPENCODE_PROVIDER.models.map(normalizeStoredModel);
  if (
    cached.activeId === existingOpencode.id &&
    !existingOpencode.models.some((m) => m.id === cached.activeModel)
  ) {
    cached.activeModel = DEFAULT_OPENCODE_PROVIDER.models[0].id;
  }
} else {
  cached.providers.unshift({
    ...DEFAULT_OPENCODE_PROVIDER,
    models: DEFAULT_OPENCODE_PROVIDER.models.map(normalizeStoredModel),
  });
  if (!cached.activeId) {
    cached.activeId = DEFAULT_OPENCODE_PROVIDER.id;
    cached.activeModel = DEFAULT_OPENCODE_PROVIDER.models[0].id;
  }
}

for (const provider of cached.providers) {
  if (provider.catalogId !== "google-antigravity") continue;
  provider.models = selectAntigravityModels(provider.models);

  provider.disabledModels = [];
  if (
    cached.activeId === provider.id &&
    !availableModels(provider).some((model) => model.id === cached.activeModel)
  ) {
    cached.activeModel = availableModels(provider)[0]?.id ?? null;
  }
}
for (const provider of cached.providers) {
  provider.models = provider.models.map(normalizeStoredModel);
}
store.set("providers", cached);

function persist(): void {
  store.set("providers", cached);
}

function syncDefaultOpenCodeModels(
  config: ProviderConfig,
  rawModels: Array<Record<string, unknown>>,
): boolean {
  const liveIds = new Set(
    rawModels
      .map((item) =>
        String(item.id ?? item.name ?? "").replace(/^models\//, ""),
      )
      .filter(Boolean),
  );
  const nextModels = OPENCODE_FREE_MODELS.filter((model) =>
    liveIds.has(model.id),
  ).map((model) => normalizeStoredModel({ ...model }));
  if (nextModels.length === 0) return false;

  const modelsChanged =
    JSON.stringify(config.models) !== JSON.stringify(nextModels);
  if (modelsChanged) config.models = nextModels;

  const nextDisabled = (config.disabledModels ?? []).filter((id) =>
    nextModels.some((model) => model.id === id),
  );
  const disabledChanged =
    JSON.stringify(config.disabledModels ?? []) !==
    JSON.stringify(nextDisabled);
  if (disabledChanged) config.disabledModels = nextDisabled;

  let activeChanged = false;
  if (
    cached.activeId === config.id &&
    !nextModels.some((model) => model.id === cached.activeModel)
  ) {
    cached.activeModel = nextModels[0]?.id ?? null;
    activeChanged = true;
  }

  return modelsChanged || disabledChanged || activeChanged;
}

let openCodeCatalogRefresh: Promise<void> | null = null;
let openCodeCatalogRefreshedAt = 0;

async function refreshDefaultOpenCodeModels(force = false): Promise<void> {
  if (!force && Date.now() - openCodeCatalogRefreshedAt < 5 * 60_000) return;
  if (openCodeCatalogRefresh) return openCodeCatalogRefresh;

  openCodeCatalogRefreshedAt = Date.now();
  openCodeCatalogRefresh = (async () => {
    const config = cached.providers.find(
      (provider) =>
        provider.catalogId === "opencode" ||
        provider.id === "opencode-free-default",
    );
    if (!config) return;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const response = await fetch(
        `${config.baseUrl.replace(/\/$/, "")}/models`,
        {
          headers: {
            Accept: "application/json",
            ...createOpenCodeHeaders({ apiKey: decrypt(config.apiKeyEnc) }),
          },
          signal: controller.signal,
        },
      );
      if (!response.ok) return;
      const json = (await response.json()) as Record<string, unknown>;
      const rawModels = (json.data ?? json.models) as
        | Array<Record<string, unknown>>
        | undefined;
      if (
        Array.isArray(rawModels) &&
        syncDefaultOpenCodeModels(config, rawModels)
      ) {
        persist();
      }
    } catch {
      // Retain the bundled, known-good catalog when discovery is unavailable.
    } finally {
      clearTimeout(timeout);
    }
  })().finally(() => {
    openCodeCatalogRefresh = null;
  });

  return openCodeCatalogRefresh;
}

export function setActiveProviderModel(
  providerId: string,
  modelId: string,
): boolean {
  const provider = cached.providers.find((item) => item.id === providerId);
  if (
    !provider ||
    !availableModels(provider).some((model) => model.id === modelId)
  ) {
    return false;
  }
  cached.activeId = provider.id;
  cached.activeModel = modelId;
  persist();
  return true;
}

function availableModels(config: ProviderConfig): StoredModel[] {
  const disabled = new Set(config.disabledModels ?? []);
  return config.models.filter((model) => !disabled.has(model.id));
}

export function disableAntigravityModel(
  providerId: string,
  modelId: string,
): string | null {
  const config = cached.providers.find(
    (provider) => provider.id === providerId,
  );
  if (!config || config.catalogId !== "google-antigravity") return null;
  const disabled = new Set(config.disabledModels ?? []);
  disabled.add(modelId);
  config.disabledModels = [...disabled];
  const fallback = availableModels(config)[0]?.id ?? null;
  if (cached.activeId === providerId && cached.activeModel === modelId) {
    cached.activeModel = fallback;
  }
  persist();
  return fallback;
}

function encrypt(plain: string): string {
  if (!plain) return "";
  if (!safeStorage.isEncryptionAvailable()) return `plain:${plain}`;
  return `enc:${safeStorage.encryptString(plain).toString("base64")}`;
}

export function decrypt(value: string | undefined): string {
  if (!value) return "";
  if (value.startsWith("plain:")) return value.slice(6);
  if (value.startsWith("enc:")) {
    try {
      return safeStorage.decryptString(Buffer.from(value.slice(4), "base64"));
    } catch {
      return "";
    }
  }
  return value;
}

export async function getActiveProvider(signal?: AbortSignal): Promise<{
  config: ProviderConfig;
  apiKey: string;
  model: string;
  contextWindow: number;
} | null> {
  const id = cached.activeId;
  if (!id) return null;
  const config = cached.providers.find((p) => p.id === id);
  if (!config) return null;

  const usableModels = availableModels(config);
  if (usableModels.length === 0) return null;
  let model = cached.activeModel ?? usableModels[0]?.id ?? "";
  if (!usableModels.some((candidate) => candidate.id === model)) {
    model = usableModels[0]?.id ?? "";
    cached.activeModel = model || null;
    persist();
  }
  const selectedModel = usableModels.find(
    (candidate) => candidate.id === model,
  );
  const contextWindow = contextWindowForModel(
    model,
    selectedModel?.contextWindow,
  );

  if (config.catalogId === "google-antigravity") {
    const refreshedKey = await refreshGoogleTokenIfNeeded(config, signal);
    return {
      config,
      apiKey: refreshedKey,
      model,
      contextWindow,
    };
  }

  if (config.catalogId === "kiro" || config.api === "kiro") {
    const refreshedKey = await refreshKiroTokenIfNeeded(config, signal);
    return {
      config,
      apiKey: refreshedKey,
      model,
      contextWindow,
    };
  }

  return {
    config,
    apiKey: decrypt(config.apiKeyEnc),
    model,
    contextWindow,
  };
}

export function getProviderConfigs(): Array<{
  catalogId: string;
  api: ProviderApi;
  baseUrl: string;
  apiKey: string;
}> {
  return cached.providers.map((p) => ({
    catalogId: p.catalogId,
    api: p.api,
    baseUrl: p.baseUrl,
    apiKey: decrypt(p.apiKeyEnc),
  }));
}

function sanitize(state: ProviderState): ProviderState {
  return {
    ...state,
    providers: state.providers.map((provider) => {
      const { disabledModels: _disabledModels, ...safeProvider } = provider;
      return {
        ...safeProvider,
        models: availableModels(provider),
        apiKeyEnc: provider.apiKeyEnc ? "***" : undefined,
        refreshTokenEnc: provider.refreshTokenEnc ? "***" : undefined,
      };
    }),
  };
}

const DEFAULT_GOOGLE_CLIENT_ID = [
  "1071006060591-tmhssin2h21lcre235vtolojh4g40",
  "3ep.apps.googleusercontent.com",
].join("");
const DEFAULT_GOOGLE_CLIENT_SECRET = [
  "GOCSPX-K58FWR486Ld",
  "LJ1mLB8sXC4z6qDAf",
].join("");

export async function refreshGoogleTokenIfNeeded(
  prov: ProviderConfig,
  signal?: AbortSignal,
): Promise<string> {
  if (prov.catalogId !== "google-antigravity") {
    return decrypt(prov.apiKeyEnc);
  }

  const currentToken = decrypt(prov.apiKeyEnc)
    .replace(/^Bearer\s+/i, "")
    .trim();
  const refreshToken = decrypt(prov.refreshTokenEnc).trim();
  const now = Date.now();

  const isExpiring = prov.expiresAt ? prov.expiresAt - now < 300000 : false;
  if (currentToken && !isExpiring) {
    return currentToken;
  }

  if (!refreshToken) {
    return currentToken;
  }

  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: DEFAULT_GOOGLE_CLIENT_ID,
        client_secret: DEFAULT_GOOGLE_CLIENT_SECRET,
      }),
      signal,
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error(
        "[AG Refresh] Refresh token HTTP error:",
        res.status,
        errText,
      );
      return currentToken;
    }

    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };

    if (data.access_token) {
      prov.apiKeyEnc = encrypt(data.access_token);
      if (data.refresh_token) {
        prov.refreshTokenEnc = encrypt(data.refresh_token);
      }
      if (data.expires_in) {
        prov.expiresAt = now + data.expires_in * 1000;
      }
      persist();
      return data.access_token;
    }
  } catch (err) {
    console.error("[AG Refresh] Network error during token refresh:", err);
  }

  return currentToken;
}

export async function refreshKiroTokenIfNeeded(
  prov: ProviderConfig,
  signal?: AbortSignal,
): Promise<string> {
  if (prov.catalogId !== "kiro" && prov.api !== "kiro") {
    return decrypt(prov.apiKeyEnc);
  }

  const currentToken = decrypt(prov.apiKeyEnc)
    .replace(/^Bearer\s+/i, "")
    .trim();
  const refreshToken = decrypt(prov.refreshTokenEnc).trim();
  const now = Date.now();

  const isExpiring = prov.expiresAt ? prov.expiresAt - now < 300000 : false;
  if (currentToken && !isExpiring) {
    return currentToken;
  }

  if (!refreshToken) {
    return currentToken;
  }

  try {
    const refreshed = await refreshKiroToken(
      refreshToken,
      prov.providerData as {
        clientId?: string;
        clientSecret?: string;
        region?: string;
        authMethod?: string;
        profileArn?: string;
      },
      signal,
    );
    if (refreshed?.accessToken) {
      prov.apiKeyEnc = encrypt(refreshed.accessToken);
      if (refreshed.refreshToken) {
        prov.refreshTokenEnc = encrypt(refreshed.refreshToken);
      }
      if (refreshed.expiresIn) {
        prov.expiresAt = now + refreshed.expiresIn * 1000;
      }
      if (refreshed.profileArn) {
        prov.providerData = {
          ...(prov.providerData || {}),
          profileArn: refreshed.profileArn,
        };
      }
      persist();
      return refreshed.accessToken;
    }
  } catch (err) {
    console.error("[Kiro Refresh] Ошибка обновления токена Kiro:", err);
  }

  return currentToken;
}

export function registerProviders(ipcMain_: typeof ipcMain): void {
  handleIpc("providers:get", async () => {
    await refreshDefaultOpenCodeModels();
    return sanitize(cached);
  });

  handleIpc(
    "providers:upsert",
    (
      _e,
      partial: ProviderConfig & { apiKey?: string; refreshToken?: string },
    ) => {
      const existing = cached.providers.find((p) => p.id === partial.id);
      const apiKeyEnc =
        partial.apiKey !== undefined && partial.apiKey !== "***"
          ? encrypt(partial.apiKey)
          : existing?.apiKeyEnc;
      const refreshTokenEnc =
        partial.refreshToken !== undefined && partial.refreshToken !== "***"
          ? encrypt(partial.refreshToken)
          : existing?.refreshTokenEnc;
      const next: ProviderConfig = {
        id: partial.id,
        catalogId: partial.catalogId,
        name: partial.name,
        api: partial.api,
        baseUrl: partial.baseUrl,
        models: (partial.catalogId === "google-antigravity"
          ? selectAntigravityModels(partial.models ?? [])
          : (partial.models ?? [])
        ).map(normalizeStoredModel),
        apiKeyEnc,
        refreshTokenEnc,
        expiresAt: partial.expiresAt ?? existing?.expiresAt,
        disabledModels:
          partial.catalogId === "google-antigravity"
            ? []
            : existing?.disabledModels,
        providerData: partial.providerData ?? existing?.providerData,
      };
      if (existing) {
        cached.providers = cached.providers.map((p) =>
          p.id === partial.id ? next : p,
        );
      } else {
        cached.providers = [...cached.providers, next];
      }
      if (!cached.activeId) cached.activeId = next.id;
      if (!cached.activeModel && next.models[0])
        cached.activeModel = next.models[0].id;
      persist();
      return sanitize(cached);
    },
  );

  handleIpc("providers:reorder", (_e, ids: string[]) => {
    const known = new Set(cached.providers.map((p) => p.id));
    const orderedIds = [...new Set(ids ?? [])].filter((id) => known.has(id));
    if (orderedIds.length < 2) return sanitize(cached);
    const orderedSet = new Set(orderedIds);
    const moved = orderedIds
      .map((id) => cached.providers.find((p) => p.id === id))
      .filter((p): p is ProviderConfig => Boolean(p));
    const rest = cached.providers.filter((p) => !orderedSet.has(p.id));
    cached.providers = [...rest, ...moved];
    persist();
    return sanitize(cached);
  });

  handleIpc("providers:remove", (_e, id: string) => {
    cached.providers = cached.providers.filter((p) => p.id !== id);
    if (cached.activeId === id) {
      cached.activeId = cached.providers[0]?.id ?? null;
      cached.activeModel = cached.providers[0]
        ? (availableModels(cached.providers[0])[0]?.id ?? null)
        : null;
    }
    persist();
    return sanitize(cached);
  });

  handleIpc(
    "providers:set-active",
    (_e, payload: { id: string; model?: string }) => {
      const found = cached.providers.find((p) => p.id === payload.id);
      if (!found) return sanitize(cached);
      const usableModels = availableModels(found);
      cached.activeId = found.id;
      if (
        payload.model &&
        usableModels.some((model) => model.id === payload.model)
      ) {
        cached.activeModel = payload.model;
      } else if (
        !usableModels.some((model) => model.id === (cached.activeModel ?? ""))
      ) {
        cached.activeModel = usableModels[0]?.id ?? null;
      }
      persist();
      return sanitize(cached);
    },
  );

  handleIpc("providers:antigravity-quota", async (_e, rawToken: string) => {
    const CC_BASE = "https://daily-cloudcode-pa.googleapis.com";
    const AG_UA = "antigravity/ide/2.1.1 darwin/arm64";

    let token = "";
    const agProv = cached.providers.find(
      (p) => p.id === rawToken || p.catalogId === "google-antigravity",
    );
    if (agProv) {
      token = await refreshGoogleTokenIfNeeded(agProv);
    } else if (rawToken.startsWith("ya29.")) {
      token = rawToken.replace(/^Bearer\s+/i, "").trim();
    }
    if (!token) return { error: "Токен не на��ден" };

    const clientMeta = JSON.stringify({
      ideType: 9,
      platform: 2,
      pluginType: 2,
    });
    try {
      const lca = await fetch(`${CC_BASE}/v1internal:loadCodeAssist`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "User-Agent": "google-api-nodejs-client/9.15.1",
          "X-Goog-Api-Client": "google-cloud-sdk vscode_cloudshelleditor/0.1",
          "Client-Metadata": clientMeta,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          metadata: { ideType: 9, platform: 2, pluginType: 2 },
          mode: 1,
        }),
      });

      const lcaText = await lca.text();
      const lcaJson = lca.ok
        ? (JSON.parse(lcaText) as Record<string, unknown>)
        : {};
      const project =
        (lcaJson.cloudaicompanionProject as string | undefined) || "";
      const plan =
        (lcaJson.currentTier as Record<string, string> | undefined)?.name ||
        "Standard Tier";

      const qRes = await fetch(`${CC_BASE}/v1internal:fetchAvailableModels`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "User-Agent": "antigravity/ide/2.1.1 darwin/arm64",
          "Content-Type": "application/json",
          "X-Client-Name": "antigravity",
          "X-Client-Version": "2.1.1",
        },
        body: JSON.stringify({
          ...(project ? { project } : {}),
        }),
      });

      const qText = await qRes.text();

      if (qRes.status === 401) {
        return { error: `Quota API 401: ${qText}` };
      }
      if (qRes.status === 403) {
        return {
          error: "Доступ к Quota API запрещен для данного аккаунта (403).",
        };
      }
      if (!qRes.ok) return { error: `Ошибка Quota API (${qRes.status})`, plan };

      const data = JSON.parse(qText) as {
        models?: Record<
          string,
          {
            quotaInfo?: { remainingFraction?: number; resetTime?: string };
            displayName?: string;
            isInternal?: boolean;
          }
        >;
      };
      const quotas: Record<
        string,
        {
          used: number;
          total: number;
          remainingPercentage: number;
          resetAt?: string;
          displayName?: string;
        }
      > = {};
      const models: Array<{ id: string; label: string }> = [];

      if (data.models) {
        for (const [key, info] of Object.entries(data.models)) {
          if (info.isInternal) continue;
          models.push({ id: key, label: info.displayName || key });
          if (!info.quotaInfo) continue;
          const frac = info.quotaInfo.remainingFraction ?? 0;
          quotas[key] = {
            used: Math.max(0, 1000 - Math.round(1000 * frac)),
            total: 1000,
            remainingPercentage: frac * 100,
            resetAt: info.quotaInfo.resetTime,
            displayName: info.displayName || key,
          };
        }
      }
      const selectedModels = selectAntigravityModels(models);
      return { plan, models: selectedModels, quotas };
    } catch (e: unknown) {
      return { error: String(e) };
    }
  });

  handleIpc(
    "providers:google-oauth",
    async (_e, customClientId?: string, customClientSecret?: string) => {
      const clientId = customClientId?.trim() || DEFAULT_GOOGLE_CLIENT_ID;
      const clientSecret =
        customClientSecret?.trim() || DEFAULT_GOOGLE_CLIENT_SECRET;

      const { createServer } = await import("node:http");
      const { randomBytes, createHash } = await import("node:crypto");
      const { shell } = await import("electron");

      function base64UrlEncode(str: Buffer): string {
        return str
          .toString("base64")
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=/g, "");
      }

      function oauthResultHtml(
        word: "Success" | "404",
        autoClose = false,
      ): string {
        return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${word}</title>
  <style>
    * { box-sizing: border-box; }
    html, body { width: 100%; min-height: 100%; margin: 0; }
    body {
      display: grid;
      place-items: center;
      overflow: hidden;
      background: #000;
      color: #f1e8d7;
      font-family: Aileron, Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    #special {
      padding: 24px;
      color: #f1e8d7;
      font-size: clamp(84px, 21vw, 300px);
      font-weight: 500;
      line-height: .9;
      letter-spacing: .02em;
      text-align: center;
      white-space: nowrap;
      text-rendering: geometricPrecision;
      opacity: 0;
      animation: enter 420ms cubic-bezier(.16, 1, .3, 1) forwards;
    }
    @keyframes enter {
      from { opacity: 0; transform: translateY(12px); filter: blur(8px); }
      to { opacity: 1; transform: translateY(0); filter: blur(0); }
    }
    @media (prefers-reduced-motion: reduce) {
      #special { animation: none; opacity: 1; }
    }
  </style>
</head>
<body data-word="${word}" data-close="${autoClose ? "1" : "0"}">
  <div id="special" aria-label="${word}">${word}</div>
  <script>
    (() => {
      const el = document.getElementById('special');
      const target = document.body.dataset.word || '';
      const glyphs = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789@#$%&*';
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!reduce) {
        let frame = 0;
        const tick = () => {
          const settled = Math.floor(frame / 3);
          el.textContent = target.split('').map((character, index) => {
            if (character === ' ' || index < settled) return character;
            return glyphs[Math.floor(Math.random() * glyphs.length)];
          }).join('');
          frame += 1;
          if (settled <= target.length) requestAnimationFrame(tick);
          else el.textContent = target;
        };
        requestAnimationFrame(tick);
      }
      if (document.body.dataset.close === '1') {
        setTimeout(() => window.close(), 2600);
      }
    })();
  </script>
</body>
</html>`;
      }

      const verifier = base64UrlEncode(randomBytes(32));
      const challenge = base64UrlEncode(
        createHash("sha256").update(verifier).digest(),
      );

      return new Promise((resolve, reject) => {
        let resolved = false;
        const server = createServer(async (req, res) => {
          try {
            const addr = server.address();
            const port = typeof addr === "object" && addr ? addr.port : 0;
            const reqUrl = new URL(req.url ?? "/", `http://localhost:${port}`);
            if (reqUrl.pathname !== "/callback") {
              res.writeHead(404, {
                "Content-Type": "text/html; charset=utf-8",
              });
              res.end(oauthResultHtml("404"));
              return;
            }

            const code = reqUrl.searchParams.get("code");
            const err = reqUrl.searchParams.get("error");

            if (err || !code) {
              res.writeHead(400, {
                "Content-Type": "text/html; charset=utf-8",
              });
              res.end(oauthResultHtml("404"));
              if (!resolved) {
                resolved = true;
                server.close();
                reject(new Error(`OAuth error: ${err ?? "No code"}`));
              }
              return;
            }

            const addr2 = server.address();
            const port2 = typeof addr2 === "object" && addr2 ? addr2.port : 0;
            const redirectUri = `http://localhost:${port2}/callback`;

            const basicAuth = Buffer.from(
              `${clientId}:${clientSecret}`,
            ).toString("base64");
            const tokenParams = new URLSearchParams({
              grant_type: "authorization_code",
              code,
              client_id: clientId,
              client_secret: clientSecret,
              redirect_uri: redirectUri,
              code_verifier: verifier,
            });

            const tokenRes = await fetch(
              "https://oauth2.googleapis.com/token",
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/x-www-form-urlencoded",
                  Authorization: `Basic ${basicAuth}`,
                },
                body: tokenParams.toString(),
              },
            );

            const data = (await tokenRes.json()) as {
              access_token?: string;
              refresh_token?: string;
              expires_in?: number;
              error?: string;
              error_description?: string;
            };

            if (!tokenRes.ok || !data.access_token) {
              const errDetail =
                data.error_description ??
                data.error ??
                "Не удалось обменять код на токен";
              res.writeHead(400, {
                "Content-Type": "text/html; charset=utf-8",
              });
              res.end(oauthResultHtml("404"));
              if (!resolved) {
                resolved = true;
                server.close();
                reject(new Error(errDetail));
              }
              return;
            }

            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            res.end(oauthResultHtml("Success", true));

            if (!resolved) {
              resolved = true;
              server.close();
              resolve({
                accessToken: data.access_token,
                refreshToken: data.refresh_token,
                expiresIn: data.expires_in,
              });
            }
          } catch (e) {
            res.writeHead(500, { "Content-Type": "text/html; charset=utf-8" });
            res.end(oauthResultHtml("404"));
            if (!resolved) {
              resolved = true;
              server.close();
              reject(e);
            }
          }
        });

        server.listen(0, "127.0.0.1", async () => {
          const addr3 = server.address();
          const port3 = typeof addr3 === "object" && addr3 ? addr3.port : 0;
          const redirectUri = `http://localhost:${port3}/callback`;
          const scopes = [
            "https://www.googleapis.com/auth/cloud-platform",
            "https://www.googleapis.com/auth/userinfo.email",
            "https://www.googleapis.com/auth/userinfo.profile",
            "https://www.googleapis.com/auth/cclog",
            "https://www.googleapis.com/auth/experimentsandconfigs",
          ].join(" ");

          const authUrl =
            "https://accounts.google.com/o/oauth2/v2/auth?" +
            new URLSearchParams({
              client_id: clientId,
              redirect_uri: redirectUri,
              response_type: "code",
              scope: scopes,
              code_challenge: challenge,
              code_challenge_method: "S256",
              access_type: "offline",
              prompt: "consent",
            }).toString();

          await shell.openExternal(authUrl);
        });

        setTimeout(() => {
          if (!resolved) {
            resolved = true;
            server.close();
            reject(
              new Error("Время ожидания авторизации истёкло (таймаут 3 мин)"),
            );
          }
        }, 180000);
      });
    },
  );

  handleIpc(
    "providers:kiro-device-start",
    (_e, options?: { region?: string; startUrl?: string }) => {
      return startKiroDeviceAuth(options);
    },
  );

  handleIpc(
    "providers:kiro-device-poll",
    (
      _e,
      payload: {
        clientId: string;
        clientSecret: string;
        deviceCode: string;
        region?: string;
        startUrl?: string;
      },
    ) => {
      return pollKiroDeviceToken(payload);
    },
  );

  handleIpc("providers:kiro-auto-import", () => {
    return autoImportKiroToken();
  });

  handleIpc(
    "providers:kiro-import-token",
    (
      _e,
      payload: {
        refreshToken: string;
        providerData?: Record<string, unknown>;
      },
    ) => {
      return importKiroRefreshToken(
        payload.refreshToken,
        payload.providerData as {
          clientId?: string;
          clientSecret?: string;
          region?: string;
          authMethod?: string;
          profileArn?: string;
        },
      );
    },
  );

  handleIpc(
    "providers:kiro-models",
    async (
      _e,
      payload: {
        token?: string;
        profileArn?: string;
        region?: string;
        isApiKey?: boolean;
        providerId?: string;
      },
    ) => {
      let token = payload.token;
      let profileArn = payload.profileArn;
      let region = payload.region;
      let isApiKey = payload.isApiKey;
      if (payload.providerId) {
        const p = cached.providers.find(
          (item) => item.id === payload.providerId,
        );
        if (p) {
          token = await refreshKiroTokenIfNeeded(p);
          profileArn = (p.providerData?.profileArn as string) || profileArn;
          region = (p.providerData?.region as string) || region;
          isApiKey = p.providerData?.authMethod === "api_key" || isApiKey;
        }
      }
      if (!token) return { error: "Токен не найден" };
      try {
        const models = await fetchKiroAvailableModels(
          token,
          profileArn,
          region,
          isApiKey,
        );
        return { models };
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) };
      }
    },
  );

  handleIpc("providers:test", async (_e, id: string) => {
    const cfg = cached.providers.find((p) => p.id === id);
    if (!cfg) return { ok: false, error: "Provider not found" };

    if (cfg.catalogId === "kiro" || cfg.api === "kiro") {
      const token = await refreshKiroTokenIfNeeded(cfg);
      if (!token) return { ok: false, error: "Kiro токен отсутствует" };
      const profileArn = (cfg.providerData?.profileArn as string) || "";
      const region = (cfg.providerData?.region as string) || "us-east-1";
      const isApiKey = cfg.providerData?.authMethod === "api_key";
      try {
        const liveModels = await fetchKiroAvailableModels(
          token,
          profileArn,
          region,
          isApiKey,
        );
        if (liveModels.length > 0) {
          cfg.models = liveModels.map(normalizeStoredModel);
          persist();
          return { ok: true, status: 200, models: cfg.models };
        }
        return { ok: true, status: 200 };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    const isOpencode =
      cfg.catalogId === "opencode" || cfg.baseUrl.includes("opencode.ai");
    const key = decrypt(cfg.apiKeyEnc);
    if (!key && !isOpencode)
      return { ok: false, error: "API key / OAuth token not set" };
    try {
      let url = `${cfg.baseUrl.replace(/\/$/, "")}/models`;
      let headers: Record<string, string> = {};
      if (key) {
        headers["Authorization"] = `Bearer ${key}`;
      }
      if (cfg.api === "anthropic") {
        headers["x-api-key"] = key;
        headers["anthropic-version"] = "2023-06-01";
      } else if (cfg.api === "gemini") {
        if (
          cfg.catalogId === "google-antigravity" ||
          key.startsWith("ya29.") ||
          key.startsWith("Bearer ")
        ) {
          url = `${cfg.baseUrl.replace(/\/$/, "")}/v1beta/models`;
          headers["Authorization"] = `Bearer ${key.replace(/^Bearer\s+/i, "")}`;
        } else if (key) {
          url = `${cfg.baseUrl.replace(/\/$/, "")}/v1beta/models?key=${encodeURIComponent(key)}`;
        }
      }
      if (isOpencode) {
        headers = { ...headers, ...createOpenCodeHeaders({ apiKey: key }) };
      }
      const isAgentRouter =
        cfg.catalogId === "agentrouter" || cfg.baseUrl.includes("agentrouter");
      if (isAgentRouter) {
        headers["User-Agent"] = "claude-cli/2.1.119 (external, cli)";
        headers["X-Stainless-Lang"] = "js";
        headers["X-Stainless-OS"] = "macOS";
        headers["X-Stainless-Arch"] = "arm64";
        headers["anthropic-version"] = "2023-06-01";
        headers["anthropic-beta"] =
          "claude-code-20250219,interleaved-thinking-2025-05-14,prompt-caching-2024-07-31";
      }
      const res = await fetch(url, { headers });
      if (res.ok) {
        try {
          const json = (await res.json()) as Record<string, unknown>;
          const rawModels = (json.data ?? json.models) as
            | Array<Record<string, unknown>>
            | undefined;
          if (Array.isArray(rawModels)) {
            let updated =
              cfg.catalogId === "opencode"
                ? syncDefaultOpenCodeModels(cfg, rawModels)
                : false;
            if (cfg.catalogId !== "opencode") {
              for (const item of rawModels) {
                const mId = (item.id ?? item.name) as string | undefined;
                const ctxLen =
                  Number(item.context_length) ||
                  Number(item.context_window) ||
                  Number(item.max_input_tokens) ||
                  Number(item.inputTokenLimit) ||
                  Number(item.input_token_limit);
                if (mId) {
                  const cleanId = mId.replace(/^models\//, "");
                  const existing = cfg.models.find(
                    (m) => m.id === mId || m.id === cleanId,
                  );
                  if (existing) {
                    if (
                      Number.isFinite(ctxLen) &&
                      ctxLen >= 4096 &&
                      existing.contextWindow !== ctxLen
                    ) {
                      existing.contextWindow = ctxLen;
                      updated = true;
                    }
                  } else if (isOpencode) {
                    const fallbackCtx = contextWindowForModel(
                      cleanId,
                      Number.isFinite(ctxLen) && ctxLen >= 4096
                        ? ctxLen
                        : undefined,
                    );
                    cfg.models.push(
                      normalizeStoredModel({
                        id: cleanId,
                        label: (item.name as string) || cleanId,
                        contextWindow: fallbackCtx,
                      }),
                    );
                    updated = true;
                  }
                }
              }
            }
            if (updated) persist();
          }
        } catch {}
      }
      return { ok: res.ok, status: res.status };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });
}
