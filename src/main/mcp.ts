import { ipcMain } from "electron";
import { handleIpc } from "./ipcHelper";
import Store from "electron-store";
import { disposeMcpSession } from "./mcpRuntime";

export type McpTransport = "stdio" | "http" | "sse";

export interface McpServer {
  id: string;
  name: string;
  transport: McpTransport;
  enabled: boolean;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

interface State {
  servers: McpServer[];
}

const DEFAULTS: State = { servers: [] };
const store = new Store<{ mcp: State }>({
  name: "sreda-mcp",
  defaults: { mcp: DEFAULTS },
});
let cached: State = { ...DEFAULTS, ...store.get("mcp") };

function persist(): void {
  store.set("mcp", cached);
}

function safeRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(
        ([key, item]) =>
          Boolean(key.trim()) && item !== undefined && item !== null,
      )
      .map(([key, item]) => [key.trim(), String(item)]),
  );
}

function normalize(input: Partial<McpServer> & { id?: string }): McpServer {
  const id = input.id?.trim() || `mcp-${Date.now().toString(36)}`;
  const transport: McpTransport = ["stdio", "http", "sse"].includes(
    String(input.transport),
  )
    ? (input.transport as McpTransport)
    : "stdio";
  return {
    id,
    name: (input.name ?? "").trim() || "mcp-server",
    transport,
    enabled: input.enabled ?? true,
    command: transport === "stdio" ? input.command?.trim() || "" : undefined,
    args:
      transport === "stdio" && Array.isArray(input.args)
        ? input.args.map(String)
        : transport === "stdio"
          ? []
          : undefined,
    env: transport === "stdio" ? safeRecord(input.env) : undefined,
    url: transport !== "stdio" ? input.url?.trim() || "" : undefined,
    headers: transport !== "stdio" ? safeRecord(input.headers) : undefined,
  };
}

export function addMcpServer(
  input: Partial<McpServer> & { id?: string },
): McpServer {
  const next = normalize(input);
  const existing = cached.servers.findIndex(
    (server) =>
      server.id === next.id ||
      server.name.toLowerCase() === next.name.toLowerCase(),
  );
  if (existing >= 0) {
    const id = cached.servers[existing].id;
    disposeMcpSession(id);
    cached.servers = cached.servers.map((server, index) =>
      index === existing ? { ...next, id } : server,
    );
  } else {
    cached.servers = [...cached.servers, next];
  }
  persist();
  return existing >= 0 ? cached.servers[existing] : next;
}

export function listMcpServers(): McpServer[] {
  return cached.servers.map((server) => ({
    ...server,
    args: server.args ? [...server.args] : undefined,
    env: server.env ? { ...server.env } : undefined,
    headers: server.headers ? { ...server.headers } : undefined,
  }));
}

export function findMcpServer(query: string): McpServer | undefined {
  const key = query.trim().toLowerCase();
  if (!key) return undefined;
  return listMcpServers().find(
    (server) =>
      server.id.toLowerCase() === key || server.name.toLowerCase() === key,
  );
}

export function removeMcpServer(idOrName: string): McpServer[] {
  const key = idOrName.trim().toLowerCase();
  const removed = cached.servers.filter(
    (server) =>
      server.id.toLowerCase() === key || server.name.toLowerCase() === key,
  );
  for (const server of removed) disposeMcpSession(server.id);
  cached.servers = cached.servers.filter(
    (server) =>
      server.id.toLowerCase() !== key && server.name.toLowerCase() !== key,
  );
  persist();
  return listMcpServers();
}

export function setMcpServerEnabled(
  idOrName: string,
  enabled: boolean,
): McpServer[] {
  const key = idOrName.trim().toLowerCase();
  cached.servers = cached.servers.map((server) => {
    if (server.id.toLowerCase() !== key && server.name.toLowerCase() !== key)
      return server;
    if (!enabled) disposeMcpSession(server.id);
    return { ...server, enabled };
  });
  persist();
  return listMcpServers();
}

export function registerMcp(ipcMain_: typeof ipcMain): void {
  void ipcMain_;
  handleIpc("mcp:list", () => listMcpServers());
  handleIpc(
    "mcp:upsert",
    (_e, payload: Partial<McpServer> & { id?: string }) => {
      addMcpServer(payload);
      return listMcpServers();
    },
  );
  handleIpc("mcp:remove", (_e, id: string) => removeMcpServer(id));
  handleIpc("mcp:set-enabled", (_e, id: string, enabled: boolean) =>
    setMcpServerEnabled(id, enabled),
  );
}
