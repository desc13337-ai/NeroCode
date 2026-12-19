import {
  contextBridge,
  ipcRenderer,
  webUtils,
  type IpcRendererEvent,
} from "electron";
import type { ContextUsageSnapshot } from "../shared/contextUsage.ts";
import type { PluginState } from "../shared/pluginTypes.ts";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
  reasoning_content?: string;
  reasoningContent?: string;
}

interface BrowserCommandPayload {
  kind: "navigate" | "capture";
  url?: string;
  captureKind?: "text" | "screenshot";
  requestId?: string;
}

interface PluginDebugLogEntry {
  id: string;
  pluginId?: string;
  timestamp: string;
  level: "info" | "warn" | "error";
  message: string;
  details?: unknown;
}

const api = {
  window: {
    platform: process.platform as NodeJS.Platform,
    minimize: () => ipcRenderer.invoke("window:minimize"),
    toggleMaximize: () =>
      ipcRenderer.invoke("window:toggle-maximize") as Promise<boolean>,
    close: () => ipcRenderer.invoke("window:close"),
    isMaximized: () =>
      ipcRenderer.invoke("window:is-maximized") as Promise<boolean>,
    zoom: (delta: number) =>
      ipcRenderer.invoke("window:zoom", delta) as Promise<number>,
    onMaximizedChange: (cb: (maximized: boolean) => void) => {
      const listener = (_e: unknown, value: boolean): void => cb(value);
      ipcRenderer.on("window:maximized", listener);
      return () => {
        ipcRenderer.removeListener("window:maximized", listener);
      };
    },
    onFullScreenChange: (cb: (fullscreen: boolean) => void) => {
      const listener = (_e: unknown, value: boolean): void => cb(value);
      ipcRenderer.on("window:fullscreen", listener);
      return () => {
        ipcRenderer.removeListener("window:fullscreen", listener);
      };
    },
    setRepresentedFile: (path: string | null, isDirty?: boolean) =>
      ipcRenderer.invoke("app:set-represented-file", {
        path,
        isDirty,
      }) as Promise<boolean>,
  },
  app: {
    about: () =>
      ipcRenderer.invoke("app:about") as Promise<{
        name: string;
        version: string;
        electron: string;
        chromium: string;
        node: string;
        v8: string;
        os: string;
      }>,
    showAbout: () => ipcRenderer.invoke("app:show-about") as Promise<boolean>,
    copy: (text: string) =>
      ipcRenderer.invoke("app:clipboard-write", text) as Promise<boolean>,
    paste: () => ipcRenderer.invoke("app:clipboard-read") as Promise<string>,
    openAgentWindow: () =>
      ipcRenderer.invoke("app:open-agent-window") as Promise<boolean>,
    returnToIde: (sessionSnapshot?: unknown) =>
      ipcRenderer.invoke(
        "app:return-to-ide",
        sessionSnapshot,
      ) as Promise<boolean>,
    onAgentSessions: (cb: (payload: unknown) => void) => {
      const listener = (_e: unknown, payload: unknown): void => cb(payload);
      ipcRenderer.on("app:agent-sessions", listener);
      return () => {
        ipcRenderer.removeListener("app:agent-sessions", listener);
      };
    },
    onOpenPath: (cb: (payload: { path: string; isDir: boolean }) => void) => {
      const listener = (
        _e: unknown,
        payload: { path: string; isDir: boolean },
      ): void => cb(payload);
      ipcRenderer.on("app:open-path", listener);
      return () => {
        ipcRenderer.removeListener("app:open-path", listener);
      };
    },
    onMenuAction: (cb: (action: string) => void) => {
      const listener = (_e: unknown, action: string): void => cb(action);
      ipcRenderer.on("menu:action", listener);
      return () => {
        ipcRenderer.removeListener("menu:action", listener);
      };
    },
    showContextMenu: (
      items: Array<{
        id: string;
        label?: string;
        shortcut?: string;
        danger?: boolean;
        disabled?: boolean;
        separator?: boolean;
      }>,
    ) =>
      ipcRenderer.invoke("app:show-context-menu", items) as Promise<
        string | null
      >,
    setLanguage: (lang: string) => ipcRenderer.invoke("app:set-language", lang),
  },
  project: {
    openDialog: (title?: string) =>
      ipcRenderer.invoke("project:open-dialog", title) as Promise<{
        path: string;
        name: string;
      } | null>,
    reveal: (path: string) =>
      ipcRenderer.invoke("project:reveal", path) as Promise<boolean>,
  },
  fs: {
    openFolder: () =>
      ipcRenderer.invoke("fs:open-folder") as Promise<{
        path: string;
        name: string;
      } | null>,
    openFile: () =>
      ipcRenderer.invoke("fs:open-file") as Promise<{
        path: string;
        name: string;
        content: string;
      } | null>,
    readDir: (dir: string) =>
      ipcRenderer.invoke("fs:read-dir", dir) as Promise<
        { name: string; path: string; isDir: boolean }[]
      >,
    readFile: (path: string, encoding?: string) =>
      ipcRenderer.invoke("fs:read-file", path, encoding) as Promise<{
        path: string;
        name: string;
        content: string;
        encoding?: string;
      } | null>,
    save: (payload: {
      path: string | null;
      content: string;
      encoding?: string;
    }) =>
      ipcRenderer.invoke("fs:save", payload) as Promise<{
        path: string;
        name: string;
      } | null>,
    readBinary: (path: string) =>
      ipcRenderer.invoke("fs:read-binary", path) as Promise<{
        path: string;
        name: string;
        base64: string;
        size: number;
      } | null>,
    writeBinary: (payload: { path: string; base64: string }) =>
      ipcRenderer.invoke("fs:write-binary", payload) as Promise<
        { path: string; name: string } | { error: string }
      >,
    saveAs: (payload: { content: string; suggestedName?: string }) =>
      ipcRenderer.invoke("fs:save-as", payload) as Promise<{
        path: string;
        name: string;
      } | null>,
    rename: (payload: { path: string; newName: string }) =>
      ipcRenderer.invoke("fs:rename", payload) as Promise<
        { path: string; name: string } | { error: string }
      >,
    deletePath: (path: string) =>
      ipcRenderer.invoke("fs:delete", path) as Promise<boolean>,
    createFile: (payload: { dir: string; name?: string }) =>
      ipcRenderer.invoke("fs:create-file", payload) as Promise<
        { path: string; name: string } | { error: string }
      >,
    createDir: (payload: { dir: string; name?: string }) =>
      ipcRenderer.invoke("fs:create-dir", payload) as Promise<
        { path: string; name: string } | { error: string }
      >,
    move: (payload: { source: string; destDir: string }) =>
      ipcRenderer.invoke("fs:move", payload) as Promise<
        { path: string; name: string } | { error: string }
      >,
    import: (payload: { sources: string[]; destDir: string }) =>
      ipcRenderer.invoke("fs:import", payload) as Promise<{
        imported: { path: string; name: string }[];
      }>,
    importData: (payload: {
      destDir: string;
      files: { name: string; base64: string }[];
    }) =>
      ipcRenderer.invoke("fs:import-data", payload) as Promise<{
        imported: { path: string; name: string }[];
      }>,
    pathForFile: (file: File): string => webUtils.getPathForFile(file),
    showInFolder: (path: string) =>
      ipcRenderer.invoke("fs:show-in-folder", path) as Promise<boolean>,
    revealInFinder: (path: string) =>
      ipcRenderer.invoke("fs:reveal", path) as Promise<boolean>,
    quickLook: (path: string) =>
      ipcRenderer.invoke("fs:quick-look", path) as Promise<boolean>,
    revert: (payload: { path: string; before: string; existed: boolean }) =>
      ipcRenderer.invoke("fs:revert", payload) as Promise<boolean>,
    search: (root: string, query: string, limit?: number) =>
      ipcRenderer.invoke("fs:search", { root, query, limit }) as Promise<
        { name: string; path: string; isDir: boolean }[]
      >,
    searchSymbols: (root: string, query: string, limit?: number) =>
      ipcRenderer.invoke("fs:search-symbols", {
        root,
        query,
        limit,
      }) as Promise<
        { name: string; path: string; line: number; kind: string }[]
      >,
    searchContent: (payload: {
      root: string;
      query: string;
      regex?: boolean;
      caseSensitive?: boolean;
      wholeWord?: boolean;
      include?: string;
      exclude?: string;
      maxResults?: number;
    }) =>
      ipcRenderer.invoke("fs:search-content", payload) as Promise<{
        results: {
          path: string;
          relPath: string;
          matches: {
            line: number;
            column: number;
            length: number;
            preview: string;
          }[];
        }[];
        truncated: boolean;
        error?: string;
      }>,
    replaceInFile: (payload: {
      path: string;
      query: string;
      replacement: string;
      regex?: boolean;
      caseSensitive?: boolean;
      wholeWord?: boolean;
    }) =>
      ipcRenderer.invoke("fs:replace-in-file", payload) as Promise<{
        ok: boolean;
        changed?: number;
        error?: string;
      }>,
    newTerminal: (cwd: string | null) =>
      ipcRenderer.invoke("terminal:new", cwd) as Promise<boolean>,
  },
  lsp: {
    open: (p: {
      root: string;
      languageId: string;
      uri: string;
      text: string;
    }) => ipcRenderer.invoke("lsp:open", p) as Promise<{ ok: boolean }>,
    change: (p: {
      root: string;
      languageId: string;
      uri: string;
      version: number;
      text: string;
    }) => ipcRenderer.invoke("lsp:change", p) as Promise<{ ok: boolean }>,
    close: (p: { root: string; languageId: string; uri: string }) =>
      ipcRenderer.invoke("lsp:close", p) as Promise<{ ok: boolean }>,
    completion: (p: {
      root: string;
      languageId: string;
      uri: string;
      line: number;
      character: number;
    }) => ipcRenderer.invoke("lsp:completion", p) as Promise<unknown>,
    hover: (p: {
      root: string;
      languageId: string;
      uri: string;
      line: number;
      character: number;
    }) => ipcRenderer.invoke("lsp:hover", p) as Promise<unknown>,
    definition: (p: {
      root: string;
      languageId: string;
      uri: string;
      line: number;
      character: number;
    }) => ipcRenderer.invoke("lsp:definition", p) as Promise<unknown>,
    onDiagnostics: (
      cb: (payload: { uri: string; diagnostics: unknown[] }) => void,
    ) => {
      const listener = (
        _e: unknown,
        payload: { uri: string; diagnostics: unknown[] },
      ): void => cb(payload);
      ipcRenderer.on("lsp:diagnostics", listener);
      return () => {
        ipcRenderer.removeListener("lsp:diagnostics", listener);
      };
    },
  },
  browser: {
    onCommand: (cb: (payload: BrowserCommandPayload) => void) => {
      const listener = (
        _e: IpcRendererEvent,
        payload: BrowserCommandPayload,
      ): void => cb(payload);
      ipcRenderer.on("browser:command", listener);
      return () => {
        ipcRenderer.removeListener("browser:command", listener);
      };
    },
    captureResult: (payload: {
      requestId: string;
      ok: boolean;
      data?: string;
      url?: string;
      title?: string;
      error?: string;
    }) => ipcRenderer.send("browser:capture-result", payload),
  },
  workspace: {
    onChanged: (
      cb: (payload: {
        tool: string;
        cwd: string | null;
        path: string | null;
      }) => void,
    ) => {
      const listener = (
        _e: unknown,
        payload: { tool: string; cwd: string | null; path: string | null },
      ): void => cb(payload);
      ipcRenderer.on("workspace:changed", listener);
      return () => {
        ipcRenderer.removeListener("workspace:changed", listener);
      };
    },
  },
  settings: {
    getGeneral: () =>
      ipcRenderer.invoke("settings:get-general") as Promise<{
        language:
          "en" | "zh" | "hi" | "es" | "fr" | "ar" | "bn" | "pt" | "ru" | "id";
        theme: "dark" | "light";
        themeId: string;
        defaultShell:
          "auto" | "cmd" | "powershell" | "pwsh" | "bash" | "zsh" | "gitbash";
        enterToSend: boolean;
        autosave: boolean;
        personalizePrompt: string;
    autoContinue: boolean;
    strictPlan: boolean;
    quietAgent: boolean;
    collapseWork: boolean;
        restoreOnStart: boolean;
        autoUpdate: boolean;
        telemetry: boolean;
        terminalAutoScroll: boolean;
        richFileIcons: boolean;
        panelLayout: "files-left" | "chat-left";
        pluginDebugMode: boolean;
      }>,
    setGeneral: (partial: Record<string, unknown>) =>
      ipcRenderer.invoke("settings:set-general", partial) as Promise<unknown>,
    onSettingsChanged: (cb: (settings: unknown) => void) => {
      const listener = (_e: unknown, value: unknown): void => cb(value);
      ipcRenderer.on("settings:changed", listener);
      return () => {
        ipcRenderer.removeListener("settings:changed", listener);
      };
    },
  },
  editor: {
    open: (path: string) =>
      ipcRenderer.invoke("editor:open", path) as Promise<boolean>,
    openDiff: (payload: { path: string; original: string; modified: string }) =>
      ipcRenderer.invoke("editor:open-diff", payload) as Promise<boolean>,
    onOpenFile: (cb: (path: string) => void) => {
      const listener = (_e: unknown, path: string): void => cb(path);
      ipcRenderer.on("editor:open-file", listener);
      return () => {
        ipcRenderer.removeListener("editor:open-file", listener);
      };
    },
    onOpenDiff: (
      cb: (payload: {
        path: string;
        original: string;
        modified: string;
      }) => void,
    ) => {
      const listener = (
        _e: unknown,
        payload: { path: string; original: string; modified: string },
      ): void => cb(payload);
      ipcRenderer.on("editor:open-diff", listener);
      return () => {
        ipcRenderer.removeListener("editor:open-diff", listener);
      };
    },
    minimize: () => ipcRenderer.invoke("editor-window:minimize"),
    toggleMaximize: () =>
      ipcRenderer.invoke("editor-window:toggle-maximize") as Promise<boolean>,
    close: () => ipcRenderer.invoke("editor-window:close"),
  },
  terminal: {
    spawn: (id: string, cwd: string | null, cols: number, rows: number) =>
      ipcRenderer.invoke("terminal:spawn", { id, cwd, cols, rows }) as Promise<{
        pid: number;
        reused: boolean;
      }>,
    spawnRemote: (
      id: string,
      connId: string,
      cwd: string | null,
      cols: number,
      rows: number,
    ) =>
      ipcRenderer.invoke("terminal:spawn-remote", {
        id,
        connId,
        cwd,
        cols,
        rows,
      }) as Promise<{
        pid: number;
        reused: boolean;
      }>,
    write: (id: string, data: string) =>
      ipcRenderer.invoke("terminal:write", id, data) as Promise<boolean>,
    interrupt: (id: string) =>
      ipcRenderer.invoke("terminal:interrupt", id) as Promise<boolean>,
    resize: (id: string, cols: number, rows: number) =>
      ipcRenderer.invoke("terminal:resize", id, cols, rows) as Promise<boolean>,
    kill: (id: string) =>
      ipcRenderer.invoke("terminal:kill", id) as Promise<boolean>,
    onData: (cb: (id: string, data: string) => void) => {
      const listener = (_e: unknown, id: string, data: string): void =>
        cb(id, data);
      ipcRenderer.on("terminal:data", listener);
      return () => {
        ipcRenderer.removeListener("terminal:data", listener);
      };
    },
    onExit: (cb: (id: string, code: number) => void) => {
      const listener = (_e: unknown, id: string, code: number): void =>
        cb(id, code);
      ipcRenderer.on("terminal:exit", listener);
      return () => {
        ipcRenderer.removeListener("terminal:exit", listener);
      };
    },
  },
  agent: {
    send: (
      requestId: string,
      messages: ChatMessage[],
      opts?: {
        cwd: string | null;
        access?: "normal" | "high";
        editMode?: "auto" | "ask" | "readonly";
        webEnabled?: boolean;
        chatTools?: import("../shared/chatTools").ChatTools;
        reasoningEffort?: "low" | "medium" | "high" | "xhigh" | "max";
      },
    ) =>
      ipcRenderer.send(
        "agent:send",
        requestId,
        messages,
        opts ?? { cwd: null },
      ),
    abort: (requestId: string) => ipcRenderer.send("agent:abort", requestId),
    confirmResponse: (confirmId: string, allowed: boolean) =>
      ipcRenderer.send("agent:confirm-response", confirmId, allowed),
    onChunk: (cb: (requestId: string, chunk: string) => void) => {
      const listener = (_e: unknown, id: string, chunk: string): void =>
        cb(id, chunk);
      ipcRenderer.on("agent:chunk", listener);
      return () => {
        ipcRenderer.removeListener("agent:chunk", listener);
      };
    },
    onReasoning: (cb: (requestId: string, chunk: string) => void) => {
      const listener = (_e: unknown, id: string, chunk: string): void =>
        cb(id, chunk);
      ipcRenderer.on("agent:reasoning", listener);
      return () => {
        ipcRenderer.removeListener("agent:reasoning", listener);
      };
    },
    onContextUsage: (
      cb: (requestId: string, usage: ContextUsageSnapshot) => void,
    ) => {
      const listener = (
        _e: unknown,
        id: string,
        usage: ContextUsageSnapshot,
      ): void => cb(id, usage);
      ipcRenderer.on("agent:context-usage", listener);
      return () => {
        ipcRenderer.removeListener("agent:context-usage", listener);
      };
    },
    onAborted: (cb: (requestId: string, stopped: boolean) => void) => {
      const listener = (_e: unknown, id: string, stopped: boolean): void =>
        cb(id, stopped);
      ipcRenderer.on("agent:aborted", listener);
      return () => {
        ipcRenderer.removeListener("agent:aborted", listener);
      };
    },
    onTool: (
      cb: (
        requestId: string,
        event: {
          id: string;
          name: string;
          input: Record<string, unknown>;
          status: "running" | "done" | "confirm-pending" | "confirm-resolved";
          result?: string;
          meta?: {
            path: string;
            added: number;
            removed: number;
            diff: string;
            before?: string;
            existed?: boolean;
          };
          command?: string;
          mutated?: boolean;
          image?: string;
          confirmId?: string;
          confirmTarget?: string;
          confirmAllowed?: boolean;
          activityLanguage?:
            "en" | "zh" | "hi" | "es" | "fr" | "ar" | "bn" | "pt" | "ru" | "id";
          memoryHit?: boolean;
        },
      ) => void,
    ) => {
      const listener = (
        _e: unknown,
        id: string,
        ev: {
          id: string;
          name: string;
          input: Record<string, unknown>;
          status: "running" | "done" | "confirm-pending" | "confirm-resolved";
          result?: string;
          meta?: {
            path: string;
            added: number;
            removed: number;
            diff: string;
            before?: string;
            existed?: boolean;
          };
          command?: string;
          mutated?: boolean;
          image?: string;
          confirmId?: string;
          confirmTarget?: string;
          confirmAllowed?: boolean;
          activityLanguage?:
            "en" | "zh" | "hi" | "es" | "fr" | "ar" | "bn" | "pt" | "ru" | "id";
          memoryHit?: boolean;
        },
      ): void => cb(id, ev);
      ipcRenderer.on("agent:tool", listener);
      return () => {
        ipcRenderer.removeListener("agent:tool", listener);
      };
    },
    onDone: (cb: (requestId: string) => void) => {
      const listener = (_e: unknown, id: string): void => cb(id);
      ipcRenderer.on("agent:done", listener);
      return () => {
        ipcRenderer.removeListener("agent:done", listener);
      };
    },
    onError: (cb: (requestId: string, message: string) => void) => {
      const listener = (_e: unknown, id: string, message: string): void =>
        cb(id, message);
      ipcRenderer.on("agent:error", listener);
      return () => {
        ipcRenderer.removeListener("agent:error", listener);
      };
    },
  },
  providers: {
    renameModel:(id:string,model:string,label:string)=>ipcRenderer.invoke("providers:rename-model",id,model,label) as Promise<unknown>,
    probe:(providerId:string,modelId:string)=>ipcRenderer.invoke("providers:probe",providerId,modelId) as Promise<{ms:number}|{error:string}>,
    chatgpt:()=>ipcRenderer.invoke("providers:chatgpt") as Promise<unknown>,
    reorder:(ids:string[])=>ipcRenderer.invoke("providers:reorder",ids) as Promise<unknown>,
    get: () =>
      ipcRenderer.invoke("providers:get") as Promise<{
        providers: Array<{
          id: string;
          catalogId: string;
          name: string;
          api: "openai" | "anthropic" | "gemini" | "custom" | "kiro";
          baseUrl: string;
          apiKeyEnc?: string;
          refreshTokenEnc?: string;
          expiresAt?: number;
          models: { id: string; label: string }[];
          providerData?: Record<string, unknown>;
        }>;
        activeId: string | null;
        activeModel: string | null;
      }>,
    upsert: (config: {
      id: string;
      catalogId: string;
      name: string;
      api: "openai" | "anthropic" | "gemini" | "custom" | "kiro";
      baseUrl: string;
      models: { id: string; label: string }[];
      apiKey?: string;
      refreshToken?: string;
      expiresAt?: number;
      providerData?: Record<string, unknown>;
    }) => ipcRenderer.invoke("providers:upsert", config) as Promise<unknown>,
    remove: (id: string) =>
      ipcRenderer.invoke("providers:remove", id) as Promise<unknown>,
    setActive: (payload: { id: string; model?: string }) =>
      ipcRenderer.invoke("providers:set-active", payload) as Promise<unknown>,
    test: (id: string) =>
      ipcRenderer.invoke("providers:test", id) as Promise<{
        ok: boolean;
        status?: number;
        error?: string;
        models?: { id: string; label: string }[];
      }>,
    googleOauth: (customClientId?: string) =>
      ipcRenderer.invoke("providers:google-oauth", customClientId) as Promise<{
        accessToken?: string;
        refreshToken?: string;
        expiresIn?: number;
        authUrl?: string;
      }>,
    kiroDeviceStart: (options?: { region?: string; startUrl?: string }) =>
      ipcRenderer.invoke("providers:kiro-device-start", options) as Promise<{
        deviceCode: string;
        userCode: string;
        verificationUri: string;
        verificationUriComplete?: string;
        expiresIn: number;
        interval: number;
        clientId: string;
        clientSecret: string;
        region: string;
        startUrl: string;
      }>,
    kiroDevicePoll: (payload: {
      clientId: string;
      clientSecret: string;
      deviceCode: string;
      region?: string;
      startUrl?: string;
    }) =>
      ipcRenderer.invoke("providers:kiro-device-poll", payload) as Promise<{
        success: boolean;
        pending?: boolean;
        error?: string;
        data?: {
          accessToken: string;
          refreshToken?: string;
          expiresIn?: number;
          profileArn?: string;
          clientId?: string;
          clientSecret?: string;
          region?: string;
          authMethod?: string;
          startUrl?: string;
          models?: Array<{ id: string; label: string; contextWindow?: number }>;
        };
      }>,
    kiroAutoImport: () =>
      ipcRenderer.invoke("providers:kiro-auto-import") as Promise<{
        found: boolean;
        error?: string;
        data?: {
          accessToken: string;
          refreshToken?: string;
          expiresIn?: number;
          profileArn?: string;
          clientId?: string;
          clientSecret?: string;
          region?: string;
          authMethod?: string;
          models?: Array<{ id: string; label: string; contextWindow?: number }>;
        };
      }>,
    kiroImportToken: (payload: {
      refreshToken: string;
      providerData?: Record<string, unknown>;
    }) =>
      ipcRenderer.invoke("providers:kiro-import-token", payload) as Promise<{
        accessToken: string;
        refreshToken?: string;
        expiresIn?: number;
        profileArn?: string;
        clientId?: string;
        clientSecret?: string;
        region?: string;
        authMethod?: string;
        models?: Array<{ id: string; label: string; contextWindow?: number }>;
      }>,
    kiroModels: (payload: {
      token?: string;
      profileArn?: string;
      region?: string;
      isApiKey?: boolean;
      providerId?: string;
    }) =>
      ipcRenderer.invoke("providers:kiro-models", payload) as Promise<{
        models?: Array<{ id: string; label: string; contextWindow?: number }>;
        error?: string;
      }>,
    antigravityQuota: (tokenOrProviderId: string) =>
      ipcRenderer.invoke(
        "providers:antigravity-quota",
        tokenOrProviderId,
      ) as Promise<{
        plan?: string;
        models?: Array<{ id: string; label: string }>;
        quotas?: Record<
          string,
          {
            used: number;
            total: number;
            remainingPercentage: number;
            resetAt?: string;
            displayName?: string;
          }
        >;
        error?: string;
      }>,
  },
  speech: {
    transcribe: (req: {
      audioBase64: string;
      mimeType: string;
      language?: string;
    }) =>
      ipcRenderer.invoke("speech:transcribe", req) as Promise<{
        ok: boolean;
        text?: string;
        error?: string;
      }>,
  },
  attachments: {
    analyze: (request: {
      name: string;
      mimeType?: string;
      dataUrl?: string;
      path?: string;
    }) =>
      ipcRenderer.invoke("attachments:analyze", request) as Promise<{
        ok: boolean;
        kind: string;
        summary: string;
        content: string;
        metadata: Record<string, string | number | boolean>;
        warnings: string[];
        error?: string;
      }>,
  },
  skills: {
    list: (root: string) =>
      ipcRenderer.invoke("skills:list", root) as Promise<
        { name: string; description: string; path: string; files: number }[]
      >,
    add: (root: string, url: string) =>
      ipcRenderer.invoke("skills:add", { root, url }) as Promise<{
        ok: boolean;
        name?: string;
        description?: string;
        files?: number;
        error?: string;
      }>,
    addFromRepo: (root: string, url: string, skill: string) =>
      ipcRenderer.invoke("skills:addFromRepo", {
        root,
        url,
        skill,
      }) as Promise<{
        ok: boolean;
        name?: string;
        description?: string;
        files?: number;
        error?: string;
      }>,
    listRepo: (url: string) =>
      ipcRenderer.invoke("skills:listRepo", url) as Promise<{
        ok: boolean;
        skills?: string[];
        error?: string;
      }>,
    create: (root: string, name: string, description: string, body: string) =>
      ipcRenderer.invoke("skills:create", {
        root,
        name,
        description,
        body,
      }) as Promise<{
        ok: boolean;
        name?: string;
        description?: string;
        error?: string;
      }>,
    remove: (root: string, name: string) =>
      ipcRenderer.invoke("skills:remove", { root, name }) as Promise<boolean>,
    sync: (root: string) =>
      ipcRenderer.invoke("skills:sync", root) as Promise<boolean>,
  },
  github: {
    getAuth: () =>
      ipcRenderer.invoke("github:get-auth") as Promise<{
        connected: boolean;
        login: string | null;
        avatarUrl: string | null;
      }>,
    connect: (pat: string) =>
      ipcRenderer.invoke("github:connect", pat) as Promise<{
        ok: boolean;
        login?: string | null;
        avatarUrl?: string | null;
        error?: string;
      }>,
    disconnect: () =>
      ipcRenderer.invoke("github:disconnect") as Promise<{ ok: boolean }>,
    listRepos: () =>
      ipcRenderer.invoke("github:list-repos") as Promise<{
        ok: boolean;
        error?: string;
        repos: Array<{
          fullName: string;
          name: string;
          owner: string;
          cloneUrl: string;
          private: boolean;
          description: string | null;
          updatedAt: string;
        }>;
      }>,
    clone: (payload: { fullName: string; cloneUrl: string }) =>
      ipcRenderer.invoke("github:clone", payload) as Promise<
        { path: string; name: string } | { error: string }
      >,
    status: (path: string) =>
      ipcRenderer.invoke("github:status", path) as Promise<{
        isRepo: boolean;
        branch?: string;
        changed?: number;
        ahead?: number;
        behind?: number;
        hasUpstream?: boolean;
      }>,
    pull: (path: string) =>
      ipcRenderer.invoke("github:pull", path) as Promise<{
        ok: boolean;
        error?: string;
      }>,
    commitPush: (payload: {
      path: string;
      message: string;
      paths?: string[];
    }) =>
      ipcRenderer.invoke("github:commit-push", payload) as Promise<{
        ok: boolean;
        error?: string;
        committed?: boolean;
      }>,
  },
  ssh: {
    clone: (payload: { url: string }) =>
      ipcRenderer.invoke("ssh:clone", payload) as Promise<
        { path: string; name: string } | { error: string }
      >,
  },
  remote: {
    list: () =>
      ipcRenderer.invoke("remote:list") as Promise<
        Array<{
          id: string;
          label: string;
          host: string;
          port: number;
          username: string;
          authType: "password" | "key";
          keyPath?: string;
          remoteRoot: string;
          hasPassword: boolean;
          hasPassphrase: boolean;
        }>
      >,
    upsert: (cfg: {
      id?: string;
      label: string;
      host: string;
      port: number;
      username: string;
      authType: "password" | "key";
      password?: string;
      keyPath?: string;
      passphrase?: string;
      remoteRoot: string;
    }) => ipcRenderer.invoke("remote:upsert", cfg) as Promise<{ id: string }>,
    remove: (id: string) =>
      ipcRenderer.invoke("remote:remove", id) as Promise<boolean>,
    connect: (id: string) =>
      ipcRenderer.invoke("remote:connect", id) as Promise<
        { id: string; label: string; rootPath: string } | { error: string }
      >,
    disconnect: (id: string) =>
      ipcRenderer.invoke("remote:disconnect", id) as Promise<boolean>,
    readDir: (path: string) =>
      ipcRenderer.invoke("remote:read-dir", path) as Promise<
        { name: string; path: string; isDir: boolean }[]
      >,
    readFile: (path: string) =>
      ipcRenderer.invoke("remote:read-file", path) as Promise<{
        path: string;
        name: string;
        content: string;
      } | null>,
    writeFile: (payload: { path: string; content: string }) =>
      ipcRenderer.invoke("remote:write-file", payload) as Promise<
        { path: string } | { error: string }
      >,
    exec: (payload: { id: string; command: string; cwd?: string }) =>
      ipcRenderer.invoke("remote:exec", payload) as Promise<{
        code: number;
        stdout: string;
        stderr: string;
      }>,
  },
  mcp: {
    list: () =>
      ipcRenderer.invoke("mcp:list") as Promise<
        Array<{
          id: string;
          name: string;
          transport: "stdio" | "http" | "sse";
          enabled: boolean;
          command?: string;
          args?: string[];
          env?: Record<string, string>;
          url?: string;
          headers?: Record<string, string>;
        }>
      >,
    upsert: (server: {
      id?: string;
      name: string;
      transport: "stdio" | "http" | "sse";
      enabled?: boolean;
      command?: string;
      args?: string[];
      env?: Record<string, string>;
      url?: string;
      headers?: Record<string, string>;
    }) => ipcRenderer.invoke("mcp:upsert", server) as Promise<unknown>,
    remove: (id: string) =>
      ipcRenderer.invoke("mcp:remove", id) as Promise<unknown>,
    setEnabled: (id: string, enabled: boolean) =>
      ipcRenderer.invoke("mcp:set-enabled", id, enabled) as Promise<unknown>,
  },
  plugins: {
    list: (workspaceRoot?: string) =>
      ipcRenderer.invoke("plugins:list", workspaceRoot) as Promise<
        PluginState[]
      >,
    readFile: (filePath: string) =>
      ipcRenderer.invoke("plugins:read-file", filePath) as Promise<string>,
    onChanged: (callback: () => void) => {
      const listener = (): void => callback();
      ipcRenderer.on("plugins:changed", listener);
      return () => {
        ipcRenderer.removeListener("plugins:changed", listener);
      };
    },
    onDebugLog: (callback: (entry: PluginDebugLogEntry) => void) => {
      const listener = (
        _event: IpcRendererEvent,
        entry: PluginDebugLogEntry,
      ): void => callback(entry);
      ipcRenderer.on("plugins:debug-log", listener);
      return () => {
        ipcRenderer.removeListener("plugins:debug-log", listener);
      };
    },
  },
  crabplugins: {
    setProjectRoot: (projectRoot: string | null) =>
      ipcRenderer.invoke("crabplugins:set-project-root", { projectRoot }),
    snapshot: (refresh?: boolean) =>
      ipcRenderer.invoke("crabplugins:snapshot", { refresh }),
    list: () => ipcRenderer.invoke("crabplugins:list", {}),
    details: (id: string) => ipcRenderer.invoke("crabplugins:details", { id }),
    marketplaces: () => ipcRenderer.invoke("crabplugins:marketplaces", {}),
    addMarketplace: (spec: string, scope?: string) =>
      ipcRenderer.invoke("crabplugins:marketplace-add", {
        source: spec,
        scope,
      }),
    updateMarketplace: (name: string) =>
      ipcRenderer.invoke("crabplugins:marketplace-update", { name }),
    removeMarketplace: (name: string, scope?: string) =>
      ipcRenderer.invoke("crabplugins:marketplace-remove", { name, scope }),
    install: (spec: string, scope?: string) =>
      ipcRenderer.invoke("crabplugins:install", { id: spec, scope }),
    uninstall: (id: string, scope?: string) =>
      ipcRenderer.invoke("crabplugins:uninstall", { id, scope }),
    update: (id: string) => ipcRenderer.invoke("crabplugins:update", { id }),
    setEnabled: (id: string, enabled: boolean, scope?: string) =>
      ipcRenderer.invoke("crabplugins:set-enabled", { id, enabled, scope }),
    saveConfig: (id: string, values: Record<string, unknown>, scope?: string) =>
      ipcRenderer.invoke("crabplugins:save-config", { id, values, scope }),
    validate: (target: string) =>
      ipcRenderer.invoke("crabplugins:validate", { path: target }),
    init: (options: Record<string, unknown>) =>
      ipcRenderer.invoke("crabplugins:init", options),
    command: (input: string) =>
      ipcRenderer.invoke("crabplugins:command", { input }),
    prepareInstruction: (
      invocation: string,
      kind: "auto" | "command" | "skill" = "auto",
      excluded?:string[],
    ) =>
      ipcRenderer.invoke("crabplugins:prepare-instruction", {
        invocation,
        kind,excluded,
      }) as Promise<
        | {
            ok: true;
            matched: true;
            kind: "command" | "skill";
            query: string;
            arguments: string;
            pluginName: string;
            pluginId: string;
            instructionName: string;
            qualifiedName: string;
            agentPrompt: string;
            study: string;
            renderedInstruction: string;
          }
        | {
            ok: false;
            matched: true;
            query: string;
            error: string;
            candidates?: string[];
          }
        | { ok: true; matched: false; query: string }
      >,
    reload: () => ipcRenderer.invoke("crabplugins:reload", {}),
    runHooks: (
      event: string,
      payload?: Record<string, unknown>,
      matcherValue?: string,
    ) =>
      ipcRenderer.invoke("crabplugins:run-hooks", {
        event,
        payload,
        matcherValue,
      }),
    startupArgs: () => ipcRenderer.invoke("crabplugins:startup-args", {}),
    storeList: (filters?: {
      query?: string;
      category?: string;
      source?: string;
    }) => ipcRenderer.invoke("crabplugins:store-list", filters ?? {}),
    storeDetails: (id: string) =>
      ipcRenderer.invoke("crabplugins:store-details", { id }),
    storeInstall: (id: string, scope?: string) =>
      ipcRenderer.invoke("crabplugins:store-install", { id, scope }),
    localRoot: () => ipcRenderer.invoke("crabplugins:local-root", {}),
    createLocal: (options: {
      name: string;
      description?: string;
      author?: string;
      version?: string;
      include?: Record<string, boolean>;
      force?: boolean;
    }) => ipcRenderer.invoke("crabplugins:create-local", options),
    removeLocal: (id: string) =>
      ipcRenderer.invoke("crabplugins:remove-local", { id }),
    rescanLocal: () => ipcRenderer.invoke("crabplugins:rescan-local", {}),
    onChanged: (callback: () => void) => {
      const listener = (): void => callback();
      ipcRenderer.on("crabplugins:changed", listener);
      return () => {
        ipcRenderer.removeListener("crabplugins:changed", listener);
      };
    },
  },
  chats: {
    save: (id: string, messages: unknown[]) =>
      ipcRenderer.invoke("chats:save", id, messages) as Promise<boolean>,
    load: (id: string) =>
      ipcRenderer.invoke("chats:load", id) as Promise<unknown[]>,
    delete: (id: string) =>
      ipcRenderer.invoke("chats:delete", id) as Promise<boolean>,
  },
};

contextBridge.exposeInMainWorld("api", api);

export type Api = typeof api;
