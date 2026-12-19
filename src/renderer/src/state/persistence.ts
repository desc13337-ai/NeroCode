import type { AppState } from "./appReducer";
import type { ChatMessage, ToolCall } from "../domain/types";

export const STORAGE_KEY = "sreda.app.v3";

function seedState(): AppState {
  return {
    repositories: [],
    conversations: {},
    activeRepositoryId: null,
    activeConversationId: null,
    view: "chat",
    changes: {},
  };
}

export function parseState(raw: string | null): AppState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AppState;
    if (!parsed.repositories || !parsed.conversations) return null;
    if (parsed.activeRepositoryId === undefined) {
      parsed.activeRepositoryId = parsed.repositories[0]?.id ?? null;
    }
    if (!parsed.changes) parsed.changes = {};

    
    
    const repositoryPaths = new Map(
      parsed.repositories.map((repo) => [repo.id, repo.path] as const),
    );
    for (const conversation of Object.values(parsed.conversations)) {
      if (conversation.repositoryPath === undefined) {
        conversation.repositoryPath = conversation.repositoryId
          ? (repositoryPaths.get(conversation.repositoryId) ?? null)
          : null;
      }
    }
    parsed.archived??={};
    for(const c of Object.values(parsed.conversations)){
      if(c.closed || (!c.repositoryId && c.repositoryPath) || parsed.archived[c.id]){
        parsed.archived[c.id]??={...c,archivedAt:Date.now()};
        delete parsed.conversations[c.id];
      }
    }
    for(const repo of parsed.repositories)repo.conversationIds=repo.conversationIds.filter(id=>!!parsed.conversations[id]);
    const cleanedConversations = parsed.conversations;

    if (
      parsed.activeRepositoryId &&
      !parsed.repositories.some((r) => r.id === parsed.activeRepositoryId)
    ) {
      parsed.activeRepositoryId = parsed.repositories[0]?.id ?? null;
    }
    if (
      parsed.activeConversationId &&
      !cleanedConversations[parsed.activeConversationId]
    ) {
      parsed.activeConversationId = null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export function loadState(): AppState {
  try {
    return parseState(localStorage.getItem(STORAGE_KEY)) ?? seedState();
  } catch {
    return seedState();
  }
}

export const MAX_LOCAL_STORAGE_MESSAGES = 10;
const MAX_LOCAL_MESSAGE_CHARS = 100_000;
const MAX_LOCAL_TOOL_CHARS = 32_000;
const MAX_LOCAL_DATA_URL_CHARS = 96_000;
const MAX_LOCAL_CHANGE_ENTRY_CHARS = 100_000;
const MAX_LOCAL_CHANGES_TOTAL_CHARS = 400_000;
const MAX_LOCAL_CHANGES_PER_REPOSITORY = 24;

function clipped(
  value: string | undefined,
  maxChars: number,
): string | undefined {
  if (!value || value.length <= maxChars) return value;
  return `${value.slice(0, maxChars)}

[Truncated in local fallback; full content is on disk.]`;
}

const LOCAL_TOOL_DISPLAY_INPUT_KEYS = [
  "path",
  "file",
  "filePath",
  "target",
  "from",
  "to",
  "source",
  "destination",
  "command",
  "query",
  "pattern",
  "symbol",
  "url",
  "name",
  "repo",
  "branch",
  "title",
  "server",
  "tool",
  "plugin",
  "action",
  "keys",
  "host",
  "window",
  "direction",
  "amount",
  "x",
  "y",
  "ref",
  "skills",
] as const;

function compactToolInputForLocalStorage(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const compact: Record<string, unknown> = {};
  for (const key of LOCAL_TOOL_DISPLAY_INPUT_KEYS) {
    const value = input[key];
    if (typeof value === "string") {
      if (value.trim()) compact[key] = value.slice(0, 2_000);
      continue;
    }
    if (typeof value === "number" || typeof value === "boolean") {
      compact[key] = value;
      continue;
    }
    if (Array.isArray(value)) {
      const items = value
        .filter(
          (item): item is string | number | boolean =>
            typeof item === "string" ||
            typeof item === "number" ||
            typeof item === "boolean",
        )
        .slice(0, 24);
      if (items.length) compact[key] = items;
    }
  }
  return compact;
}

function compactToolForLocalStorage(tool: ToolCall): ToolCall {
  return {
    ...tool,
    input: compactToolInputForLocalStorage(tool.input),
    result: clipped(tool.result, MAX_LOCAL_TOOL_CHARS),
    image:
      tool.image && tool.image.length <= MAX_LOCAL_DATA_URL_CHARS
        ? tool.image
        : undefined,
    meta: tool.meta
      ? {
          ...tool.meta,
          diff: clipped(tool.meta.diff, MAX_LOCAL_TOOL_CHARS) ?? "",
          before: undefined,
          after: undefined,
        }
      : undefined,
  };
}

function compactMessageForLocalStorage(message: ChatMessage): ChatMessage {
  return {
    ...message,
    content: clipped(message.content, MAX_LOCAL_MESSAGE_CHARS) ?? "",
    agentContent:
      message.agentContent &&
      message.agentContent.length <= MAX_LOCAL_TOOL_CHARS
        ? message.agentContent
        : undefined,
    reasoningContent: undefined,
    reasoning_content: undefined,
    segments: undefined,
    toolCalls: message.toolCalls?.map(compactToolForLocalStorage),
    attachments: message.attachments?.map((attachment) => ({
      ...attachment,
      dataUrl:
        attachment.mimeType.startsWith("image/") &&
        attachment.dataUrl.length <= MAX_LOCAL_DATA_URL_CHARS
          ? attachment.dataUrl
          : "",
    })),
  };
}

function compactChangesForLocalStorage(
  changes: AppState["changes"],
): AppState["changes"] {
  const compact: AppState["changes"] = {};
  let totalChars = 0;
  for (const [repositoryId, entries] of Object.entries(changes)) {
    const kept: AppState["changes"][string] = [];
    for (const entry of entries.slice(0, MAX_LOCAL_CHANGES_PER_REPOSITORY)) {
      const cost = entry.diff.length + entry.before.length + entry.path.length;
      if (
        cost > MAX_LOCAL_CHANGE_ENTRY_CHARS ||
        totalChars + cost > MAX_LOCAL_CHANGES_TOTAL_CHARS
      )
        continue;
      kept.push(entry);
      totalChars += cost;
    }
    if (kept.length > 0) compact[repositoryId] = kept;
  }
  return compact;
}

export function saveState(state: AppState): void {
  try {
    
    const prunedConversations: Record<
      string,
      (typeof state.conversations)[string]
    > = {};
    let totalMessagesSaved = 0;
    for (const [id, conv] of Object.entries(state.conversations)) {
      const messages = conv.messages
        ? conv.messages
            .slice(-MAX_LOCAL_STORAGE_MESSAGES)
            .map(compactMessageForLocalStorage)
        : [];
      totalMessagesSaved += messages.length;
      prunedConversations[id] = {
        ...conv,
        messages,
      };
    }
    const sharedState: AppState = {
      ...state,
      archived:Object.fromEntries(Object.entries(state.archived??{}).map(([id,c])=>[id,{...c,messages:c.messages.slice(-MAX_LOCAL_STORAGE_MESSAGES).map(compactMessageForLocalStorage)}])),
      conversations: prunedConversations,
      changes: compactChangesForLocalStorage(state.changes),
      view: "chat",
    };
    const raw = JSON.stringify(sharedState);
    localStorage.setItem(STORAGE_KEY, raw);
    console.log(
      `[persistence] saved state to localStorage (${(raw.length / 1024).toFixed(1)} KB, ${Object.keys(prunedConversations).length} chats, ${totalMessagesSaved} fallback msgs)`,
    );
  } catch (error) {
    console.error("[persistence] failed to save state to localStorage:", error);
  }
}
