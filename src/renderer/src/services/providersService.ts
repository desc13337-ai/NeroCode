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
  providerData?: Record<string, unknown>;
}

export interface ProvidersState {
  providers: ProviderConfig[];
  activeId: string | null;
  activeModel: string | null;
}

type ProvidersListener = (state: ProvidersState) => void;

class ProvidersService {
  private listeners = new Set<ProvidersListener>();
  private readonly syncKey = "sreda.providers.sync";
  private refreshing = false;
  private refreshTimer: number | null = null;

  constructor() {
    window.addEventListener("storage", (event) => {
      if (event.key === this.syncKey) this.scheduleRefresh();
    });
    window.addEventListener("focus", () => this.scheduleRefresh());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") this.scheduleRefresh();
    });
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      void this.refresh();
    }, 120);
  }

  private publish(state: ProvidersState): ProvidersState {
    for (const listener of this.listeners) listener(state);
    return state;
  }

  private notifyPeers(): void {
    try {
      localStorage.setItem(
        this.syncKey,
        `${Date.now()}:${Math.random().toString(36).slice(2)}`,
      );
    } catch {
      
    }
  }

  async refresh(): Promise<void> {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      this.publish(await this.get());
    } catch {
      
    } finally {
      this.refreshing = false;
    }
  }

  subscribe(listener: ProvidersListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get(): Promise<ProvidersState> {
    return window.api.providers.get() as Promise<ProvidersState>;
  }

  async upsert(config: {
    id: string;
    catalogId: string;
    name: string;
    api: ProviderApi;
    baseUrl: string;
    models: StoredModel[];
    apiKey?: string;
    refreshToken?: string;
    expiresAt?: number;
    providerData?: Record<string, unknown>;
  }): Promise<ProvidersState> {
    const state = (await window.api.providers.upsert(config)) as ProvidersState;
    this.notifyPeers();
    return this.publish(state);
  }

  async renameModel(id:string,model:string,label:string):Promise<ProvidersState>{
    const next=await window.api.providers.renameModel(id,model,label) as ProvidersState;
    this.notifyPeers();
    return this.publish(next);
  }
  async chatgpt():Promise<ProvidersState>{
    const next=await window.api.providers.chatgpt() as ProvidersState
    this.notifyPeers()
    return this.publish(next)
  }
  async reorder(ids:string[]):Promise<ProvidersState>{
    const next=await window.api.providers.reorder(ids) as ProvidersState
    this.notifyPeers()
    return this.publish(next)
  }
  async remove(id: string): Promise<ProvidersState> {
    const state = (await window.api.providers.remove(id)) as ProvidersState;
    this.notifyPeers();
    return this.publish(state);
  }

  async googleOauth(customClientId?: string): Promise<{
    accessToken?: string;
    refreshToken?: string;
    expiresIn?: number;
    authUrl?: string;
  }> {
    if (typeof window.api?.providers?.googleOauth === "function") {
      return window.api.providers.googleOauth(customClientId) as Promise<{
        accessToken?: string;
        refreshToken?: string;
        expiresIn?: number;
        authUrl?: string;
      }>;
    }
    const clientId =
      customClientId?.trim() ||
      "1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com";
    const authUrl =
      "https://accounts.google.com/o/oauth2/v2/auth?" +
      new URLSearchParams({
        client_id: clientId,
        redirect_uri: "http://localhost:20128/callback",
        response_type: "code",
        scope:
          "https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/cclog https://www.googleapis.com/auth/experimentsandconfigs",
        access_type: "offline",
        prompt: "consent",
      }).toString();
    window.open(authUrl, "_blank");
    return { authUrl };
  }

  async kiroDeviceStart(options?: { region?: string; startUrl?: string }) {
    return window.api.providers.kiroDeviceStart(options);
  }

  async kiroDevicePoll(payload: {
    clientId: string;
    clientSecret: string;
    deviceCode: string;
    region?: string;
    startUrl?: string;
  }) {
    return window.api.providers.kiroDevicePoll(payload);
  }

  async kiroAutoImport() {
    return window.api.providers.kiroAutoImport();
  }

  async kiroImportToken(payload: {
    refreshToken: string;
    providerData?: Record<string, unknown>;
  }) {
    return window.api.providers.kiroImportToken(payload);
  }

  async kiroModels(payload: {
    token?: string;
    profileArn?: string;
    region?: string;
    isApiKey?: boolean;
    providerId?: string;
  }) {
    return window.api.providers.kiroModels(payload);
  }

  async setActive(payload: {
    id: string;
    model?: string;
  }): Promise<ProvidersState> {
    const state = (await window.api.providers.setActive(
      payload,
    )) as ProvidersState;
    this.notifyPeers();
    return this.publish(state);
  }

  test(id: string): Promise<{
    ok: boolean;
    status?: number;
    error?: string;
    models?: { id: string; label: string }[];
  }> {
    return window.api.providers.test(id);
  }
}

export const providersService = new ProvidersService();
