import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { McpServer } from "./mcp";

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: string | number | null;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
  method?: string;
  params?: unknown;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

interface StdioSession {
  server: McpServer;
  process: ChildProcessWithoutNullStreams;
  pending: Map<number, PendingRequest>;
  buffer: string;
  stderr: string;
  initialized: Promise<void>;
}

interface HttpSession {
  initialized: Promise<void>;
  sessionId?: string;
}

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpCallResult {
  content: unknown;
  isError: boolean;
}

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_MESSAGE_CHARS = 4_000_000;
const stdioSessions = new Map<string, StdioSession>();
const httpSessions = new Map<string, HttpSession>();
let nextRequestId = 1;

function errorMessage(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}

function validateServer(server: McpServer): void {
  if (!server.enabled)
    throw new Error(`MCP server "${server.name}" is disabled.`);
  if (server.transport === "stdio" && !server.command?.trim())
    throw new Error(`MCP server "${server.name}" has no launch command.`);
  if (server.transport !== "stdio") {
    let url: URL;
    try {
      url = new URL(server.url ?? "");
    } catch {
      throw new Error(`MCP server "${server.name}" has an invalid URL.`);
    }
    if (url.protocol !== "https:" && url.protocol !== "http:")
      throw new Error(`MCP server "${server.name}" must use HTTP or HTTPS.`);
  }
}

function rejectPending(session: StdioSession, reason: string): void {
  for (const pending of session.pending.values()) {
    clearTimeout(pending.timer);
    pending.reject(new Error(reason));
  }
  session.pending.clear();
}

function handleStdioMessage(
  session: StdioSession,
  value: JsonRpcResponse,
): void {
  if (value.id === undefined || value.id === null) return;
  const id = Number(value.id);
  const pending = session.pending.get(id);
  if (!pending) return;
  session.pending.delete(id);
  clearTimeout(pending.timer);
  if (value.error) {
    pending.reject(
      new Error(
        `${value.error.message ?? "MCP request failed"}${
          value.error.code !== undefined ? ` (${value.error.code})` : ""
        }`,
      ),
    );
    return;
  }
  pending.resolve(value.result);
}

function attachStdioReaders(session: StdioSession): void {
  session.process.stdout.setEncoding("utf8");
  session.process.stderr.setEncoding("utf8");
  session.process.stdout.on("data", (chunk: string) => {
    session.buffer += chunk;
    if (session.buffer.length > MAX_MESSAGE_CHARS) {
      rejectPending(session, "MCP server produced an oversized response.");
      session.process.kill();
      return;
    }
    while (true) {
      const newline = session.buffer.indexOf("\n");
      if (newline < 0) break;
      const line = session.buffer.slice(0, newline).trim();
      session.buffer = session.buffer.slice(newline + 1);
      if (!line) continue;
      try {
        handleStdioMessage(session, JSON.parse(line) as JsonRpcResponse);
      } catch {
        
      }
    }
  });
  session.process.stderr.on("data", (chunk: string) => {
    session.stderr = `${session.stderr}${chunk}`.slice(-8_000);
  });
  const close = (reason: string): void => {
    if (stdioSessions.get(session.server.id) === session)
      stdioSessions.delete(session.server.id);
    rejectPending(
      session,
      `${reason}${session.stderr.trim() ? `: ${session.stderr.trim().slice(-1_200)}` : ""}`,
    );
  };
  session.process.once("error", (error) =>
    close(`MCP process error: ${error.message}`),
  );
  session.process.once("close", (code) =>
    close(`MCP process exited with code ${code ?? "unknown"}`),
  );
}

function stdioRequest(
  session: StdioSession,
  method: string,
  params?: Record<string, unknown>,
): Promise<unknown> {
  if (session.process.killed || session.process.stdin.destroyed)
    return Promise.reject(
      new Error(`MCP server "${session.server.name}" is not running.`),
    );
  const id = nextRequestId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      session.pending.delete(id);
      reject(
        new Error(
          `MCP ${method} timed out after ${REQUEST_TIMEOUT_MS / 1000}s.`,
        ),
      );
    }, REQUEST_TIMEOUT_MS);
    session.pending.set(id, { resolve, reject, timer });
    session.process.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) })}\n`,
      (error) => {
        if (!error) return;
        const pending = session.pending.get(id);
        if (!pending) return;
        session.pending.delete(id);
        clearTimeout(pending.timer);
        reject(error);
      },
    );
  });
}

function stdioNotify(
  session: StdioSession,
  method: string,
  params?: Record<string, unknown>,
): void {
  session.process.stdin.write(
    `${JSON.stringify({ jsonrpc: "2.0", method, ...(params ? { params } : {}) })}\n`,
  );
}

function createStdioSession(server: McpServer): StdioSession {
  validateServer(server);
  const child = spawn(server.command as string, server.args ?? [], {
    env: { ...process.env, ...(server.env ?? {}) },
    windowsHide: true,
    stdio: "pipe",
    shell: false,
  });
  const session = {
    server,
    process: child,
    pending: new Map<number, PendingRequest>(),
    buffer: "",
    stderr: "",
    initialized: Promise.resolve(),
  } satisfies StdioSession;
  attachStdioReaders(session);
  session.initialized = stdioRequest(session, "initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "NeroCode", version: "0.3.5" },
  }).then(() => {
    stdioNotify(session, "notifications/initialized");
  });
  return session;
}

async function getStdioSession(server: McpServer): Promise<StdioSession> {
  validateServer(server);
  let session = stdioSessions.get(server.id);
  const changed =
    session &&
    (session.server.command !== server.command ||
      JSON.stringify(session.server.args ?? []) !==
        JSON.stringify(server.args ?? []) ||
      JSON.stringify(session.server.env ?? {}) !==
        JSON.stringify(server.env ?? {}));
  if (changed) {
    disposeMcpSession(server.id);
    session = undefined;
  }
  if (!session) {
    session = createStdioSession(server);
    stdioSessions.set(server.id, session);
  }
  await session.initialized;
  return session;
}

function parseEventStream(
  text: string,
  expectedId: number,
): JsonRpcResponse | null {
  const events = text.split(/\r?\n\r?\n/);
  for (const event of events) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("\n");
    if (!data) continue;
    try {
      const parsed = JSON.parse(data) as JsonRpcResponse;
      if (Number(parsed.id) === expectedId) return parsed;
    } catch {
      
    }
  }
  return null;
}

async function httpRpc(
  server: McpServer,
  session: HttpSession,
  method: string,
  params?: Record<string, unknown>,
  notification = false,
): Promise<unknown> {
  validateServer(server);
  const id = notification ? undefined : nextRequestId++;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(server.url as string, {
      method: "POST",
      headers: {
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        ...(server.headers ?? {}),
        ...(session.sessionId ? { "Mcp-Session-Id": session.sessionId } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        ...(id !== undefined ? { id } : {}),
        method,
        ...(params ? { params } : {}),
      }),
      signal: controller.signal,
    });
    const nextSessionId = response.headers.get("mcp-session-id");
    if (nextSessionId) session.sessionId = nextSessionId;
    if (notification && response.ok) return undefined;
    const body = await response.text();
    if (!response.ok)
      throw new Error(`MCP HTTP ${response.status}: ${body.slice(0, 1_200)}`);
    const contentType = response.headers.get("content-type") ?? "";
    let message: JsonRpcResponse | null = null;
    if (contentType.includes("text/event-stream")) {
      message = parseEventStream(body, id as number);
    } else {
      try {
        message = JSON.parse(body) as JsonRpcResponse;
      } catch {
        throw new Error(
          `MCP server returned invalid JSON: ${body.slice(0, 500)}`,
        );
      }
    }
    if (!message)
      throw new Error("MCP server returned no matching JSON-RPC response.");
    if (message.error)
      throw new Error(
        `${message.error.message ?? "MCP request failed"}${
          message.error.code !== undefined ? ` (${message.error.code})` : ""
        }`,
      );
    return message.result;
  } catch (error) {
    if (controller.signal.aborted) throw new Error(`MCP ${method} timed out.`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function getHttpSession(server: McpServer): Promise<HttpSession> {
  validateServer(server);
  let session = httpSessions.get(server.id);
  if (!session) {
    const next: HttpSession = { initialized: Promise.resolve() };
    next.initialized = httpRpc(nextServer(server), next, "initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "NeroCode", version: "0.3.5" },
    }).then(() =>
      httpRpc(server, next, "notifications/initialized", undefined, true).then(
        () => undefined,
      ),
    );
    session = next;
    httpSessions.set(server.id, session);
  }
  try {
    await session.initialized;
  } catch (error) {
    httpSessions.delete(server.id);
    throw error;
  }
  return session;
}


function nextServer(server: McpServer): McpServer {
  return {
    ...server,
    args: server.args ? [...server.args] : undefined,
    env: server.env ? { ...server.env } : undefined,
    headers: server.headers ? { ...server.headers } : undefined,
  };
}

async function rpc(
  server: McpServer,
  method: string,
  params?: Record<string, unknown>,
): Promise<unknown> {
  if (server.transport === "stdio") {
    const session = await getStdioSession(server);
    return stdioRequest(session, method, params);
  }
  const session = await getHttpSession(server);
  return httpRpc(server, session, method, params);
}

export async function listMcpTools(server: McpServer): Promise<McpToolInfo[]> {
  const tools: McpToolInfo[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    const result = (await rpc(
      server,
      "tools/list",
      cursor ? { cursor } : undefined,
    )) as {
      tools?: unknown[];
      nextCursor?: string;
    };
    for (const value of result?.tools ?? []) {
      if (!value || typeof value !== "object") continue;
      const row = value as Record<string, unknown>;
      if (typeof row.name !== "string" || !row.name.trim()) continue;
      tools.push({
        name: row.name,
        ...(typeof row.description === "string"
          ? { description: row.description }
          : {}),
        ...(row.inputSchema && typeof row.inputSchema === "object"
          ? { inputSchema: row.inputSchema as Record<string, unknown> }
          : {}),
      });
    }
    cursor =
      typeof result?.nextCursor === "string" ? result.nextCursor : undefined;
    if (!cursor) break;
  }
  return tools;
}

export async function callMcpTool(
  server: McpServer,
  toolName: string,
  args: Record<string, unknown>,
): Promise<McpCallResult> {
  if (!toolName.trim()) throw new Error("MCP tool name is required.");
  const result = (await rpc(server, "tools/call", {
    name: toolName,
    arguments: args,
  })) as { content?: unknown; isError?: boolean };
  return {
    content: result?.content ?? result,
    isError: Boolean(result?.isError),
  };
}

export function disposeMcpSession(serverId: string): void {
  const stdio = stdioSessions.get(serverId);
  if (stdio) {
    stdioSessions.delete(serverId);
    rejectPending(
      stdio,
      "MCP server configuration changed or was disconnected.",
    );
    try {
      stdio.process.kill();
    } catch {}
  }
  httpSessions.delete(serverId);
}

export function disposeAllMcpSessions(): void {
  for (const id of [...stdioSessions.keys()]) disposeMcpSession(id);
  httpSessions.clear();
}

export function formatMcpError(error: unknown): string {
  return errorMessage(error);
}
