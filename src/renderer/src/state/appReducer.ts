import type {
  AgentSessionSnapshot,
  Conversation,
  ID,
  Repository,
  View,
  FileChange,
  AgentPlanItem,
  MessageSegment,
} from "../domain/types";
import { createId } from "../domain/ids";
import { translate } from "../i18n";
import type { ContextUsageSnapshot } from "../../../shared/contextUsage.ts";

export const ARCHIVE_TTL = 14 * 86400000;
export interface AppState {
  archived?: Record<ID, Conversation & {archivedAt:number}>;
  repositories: Repository[];
  conversations: Record<ID, Conversation>;
  activeRepositoryId: ID | null;
  activeConversationId: ID | null;
  view: View;
  changes: Record<ID, FileChange[]>;
}

export type Action =
  | { type: "INIT"; payload: AppState }
  | { type: "SYNC_EXTERNAL_STATE"; payload: AppState }
  | { type: "CREATE_CONVERSATION"; repositoryId: ID | null }
  | { type: "ADD_CONVERSATION"; conversation: Conversation }
  | {type:"RESTORE_CHAT";id:ID}
  | {type:"PURGE_CHAT";id:ID}
  | { type: "CLOSE_CHAT"; id: ID; next: ID | null }
  | { type:"CHAT_TOOLS"; id: ID; tools:NonNullable<Conversation["chatTools"]> }
  | { type: "SELECT_CONVERSATION"; id: ID }
  | { type: "RENAME_CONVERSATION"; id: ID; title: string }
  | { type: "DELETE_CONVERSATION"; id: ID }
  | { type: "CLEAR_CONVERSATION"; id: ID }
  | { type: "TOGGLE_PIN_CONVERSATION"; id: ID }
  | { type: "OPEN_PROJECT"; repository: Repository }
  | { type: "SELECT_PROJECT"; id: ID }
  | { type: "DELETE_PROJECT"; id: ID }
  | { type: "RENAME_PROJECT"; id: ID; name: string }
  | { type: "TOGGLE_PIN_PROJECT"; id: ID }
  | {
      type: "ADD_MESSAGE";
      replaceFrom?: ID;
      conversationId: ID;
      messageId: ID;
      role: "user" | "assistant";
      content: string;
      agentContent?: string;
      streaming?: boolean;
      attachments?: import("../domain/types").Attachment[];
    }
  | { type: "APPEND_CHUNK"; conversationId: ID; messageId: ID; chunk: string }
  | {
      type: "APPEND_REASONING";
      conversationId: ID;
      messageId: ID;
      chunk: string;
    }
  | {
      type: "APPEND_PUBLIC_PROGRESS";
      conversationId: ID;
      messageId: ID;
      summary: string;
    }
  | {
      type: "UPDATE_TASK_PLAN";
      conversationId: ID;
      messageId: ID;
      items: AgentPlanItem[];
    }
  | {
      type: "TOOL_EVENT";
      conversationId: ID;
      messageId: ID;
      repositoryId: ID | null;
      tool: import("../domain/types").ToolCall;
    }
  | { type: "CLEAR_CHANGES"; repositoryId: ID }
  | { type: "REMOVE_CHANGE"; repositoryId: ID; path: string }
  | {
      type: "RECORD_CHANGE";
      repositoryId: ID;
      change: import("../domain/types").FileChange;
    }
  | {
      type: "CONTEXT_USAGE";
      conversationId: ID;
      usage: ContextUsageSnapshot;
    }
  | { type: "FINISH_MESSAGE"; conversationId: ID; messageId: ID }
  | { type: "FAIL_MESSAGE"; conversationId: ID; messageId: ID; error: string }
  | { type: "SYNC_AGENT_SESSIONS"; payload: AgentSessionSnapshot }
  | {
      type: "SET_CONVERSATION_MESSAGES";
      conversationId: ID;
      messages: import("../domain/types").ChatMessage[];
    }
  | { type: "SET_VIEW"; view: View };

function touch(conv: Conversation): Conversation {
  return { ...conv, updatedAt: Date.now() };
}

function deriveTitle(content: string): string {
  const clean = content.trim();
  if (!clean) return translate("chat.newChat");
  const first = clean
    .split(/\s+/)[0]
    .replace(/^[^\p{L}\p{N}/_-]+|[^\p{L}\p{N}/_-]+$/gu, "");
  return first || translate("chat.newChat");
}

export function newConversation(
  repositoryId: ID | null,
  repositoryPath: string | null = null,
): Conversation {
  const now = Date.now();
  return {
    id: createId("conv_"),
    title: translate("chat.newChat"),
    repositoryId,
    repositoryPath,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function newRepository(
  name: string,
  path: string | null,
  source: "folder" | "github" | "ssh" = "folder",
): Repository {
  return {
    id: createId("repo_"),
    name,
    path,
    conversationIds: [],
    source,
  };
}

export function appReducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "INIT":
      return action.payload;

    case "SYNC_EXTERNAL_STATE":
      return {
        ...action.payload,

        view: state.view,
      };

    case "CREATE_CONVERSATION": {
      const repositoryPath = action.repositoryId
        ? (state.repositories.find((r) => r.id === action.repositoryId)?.path ??
          null)
        : null;
      const conv = newConversation(action.repositoryId, repositoryPath);
      const repositories = action.repositoryId
        ? state.repositories.map((r) =>
            r.id === action.repositoryId
              ? { ...r, conversationIds: [conv.id, ...r.conversationIds] }
              : r,
          )
        : state.repositories;
      return {
        ...state,
        repositories,
        conversations: { ...state.conversations, [conv.id]: conv },
        activeRepositoryId: conv.repositoryId,
        activeConversationId: conv.id,
        view: "chat",
      };
    }

    case "ADD_CONVERSATION": {
      const conv = action.conversation;
      const repositories = conv.repositoryId
        ? state.repositories.map((r) =>
            r.id === conv.repositoryId
              ? { ...r, conversationIds: [conv.id, ...r.conversationIds] }
              : r,
          )
        : state.repositories;
      return {
        ...state,
        repositories,
        conversations: { ...state.conversations, [conv.id]: conv },
        activeRepositoryId: conv.repositoryId,
        activeConversationId: conv.id,
        view: "chat",
      };
    }

    case "CLOSE_CHAT": {
      const next = appReducer(state,{type:"DELETE_CONVERSATION",id:action.id});
      return state.activeConversationId===action.id && action.next && next.conversations[action.next]
        ? {...next,activeConversationId:action.next} : next;
    }
    case "PURGE_CHAT": {
      const archived={...state.archived};
      delete archived[action.id];
      return {...state,archived};
    }
    case "RESTORE_CHAT": {
      const item=state.archived?.[action.id];
      if(!item || Date.now()-item.archivedAt>=ARCHIVE_TTL)return state;
      const {archivedAt,...chat}=item;
      const repo=state.repositories.find(r=>r.id===chat.repositoryId || (chat.repositoryPath && r.path===chat.repositoryPath));
      const restored={...chat,closed:false,repositoryPath:repo?.path??null,repositoryId:repo?.id??null,updatedAt:Date.now()};
      return {...appReducer(state,{type:"PURGE_CHAT",id:action.id}),
        conversations:{...state.conversations,[chat.id]:restored},
        repositories:state.repositories.map(r=>r===repo?{...r,conversationIds:[chat.id,...r.conversationIds.filter(id=>id!==chat.id)]}:r)};
    }
    case "CHAT_TOOLS": {
      const c=state.conversations[action.id]
      if(!c)return state
      return {...state,conversations:{...state.conversations,[c.id]:{...c,chatTools:action.tools}}}
    }
    case "SELECT_CONVERSATION": {
      const c = state.conversations[action.id];
      if (!c) return state;
      return {
        ...state,
        activeConversationId: c.id,
        activeRepositoryId: c.repositoryId,
        conversations:{...state.conversations,[c.id]:{...c,updatedAt:Date.now()}},
        view: "chat",
      };
    }

    case "OPEN_PROJECT": {
      const existing = action.repository.path
        ? state.repositories.find((r) => r.path === action.repository.path)
        : undefined;
      if (existing) {
        return appReducer(state, { type: "SELECT_PROJECT", id: existing.id });
      }
      const repository={...action.repository,conversationIds:[]};
      return {...state,repositories:[...state.repositories,repository],activeRepositoryId:repository.id,activeConversationId:null,view:"chat"};
    }

    case "SELECT_PROJECT": {
      const repo = state.repositories.find((r) => r.id === action.id);
      if (!repo) return state;
      return {
        ...state,
        activeRepositoryId: action.id,
        activeConversationId:
          repo.conversationIds.find(
            (id) => state.conversations[id] && !state.conversations[id].closed,
          ) ?? null,
        view: "chat",
      };
    }

    case "RENAME_PROJECT": {
      return {
        ...state,
        repositories: state.repositories.map((r) =>
          r.id === action.id ? { ...r, name: action.name } : r,
        ),
      };
    }

    case "TOGGLE_PIN_PROJECT": {
      return {
        ...state,
        repositories: state.repositories.map((r) =>
          r.id === action.id ? { ...r, pinned: !r.pinned } : r,
        ),
      };
    }

    case "DELETE_PROJECT": {
      const repo = state.repositories.find((r) => r.id === action.id);
      if (!repo) return state;
      const conversations={...state.conversations};
      const archived={...state.archived};
      for(const cid of repo.conversationIds){
        const chat=conversations[cid];
        if(!chat)continue;
        archived[cid]={...chat,archivedAt:Date.now(),repositoryPath:repo.path};
        delete conversations[cid];
      }
      const repositories = state.repositories.filter((r) => r.id !== action.id);
      const activeRepositoryId =
        state.activeRepositoryId === action.id
          ? (repositories[0]?.id ?? null)
          : state.activeRepositoryId;
      const activeConversationId =
        state.activeConversationId && conversations[state.activeConversationId]
          ? state.activeConversationId
          : null;
      return {
        ...state,
        repositories,
        conversations, archived,
        activeRepositoryId,
        activeConversationId,
      };
    }

    case "RENAME_CONVERSATION": {
      const conv = state.conversations[action.id];
      if (!conv) return state;
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [action.id]: touch({
            ...conv,
            manualTitle: true,
            title: action.title,
          }),
        },
      };
    }

    case "DELETE_CONVERSATION": {
      const { [action.id]: removed, ...rest } = state.conversations;
      if(!removed)return state;
      const archived={...state.archived,[action.id]:{...removed,archivedAt:Date.now()}};
      const repositories = state.repositories.map((r) => ({
        ...r,
        conversationIds: r.conversationIds.filter((cid) => cid !== action.id),
      }));
      const activeConversationId =
        state.activeConversationId === action.id
          ? null
          : state.activeConversationId;
      return {
        ...state,
        conversations: rest, archived,
        repositories,
        activeConversationId,
      };
    }

    case "TOGGLE_PIN_CONVERSATION": {
      const conv = state.conversations[action.id];
      if (!conv) return state;
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [action.id]: { ...conv, pinned: !conv.pinned },
        },
      };
    }

    case "CLEAR_CONVERSATION": {
      const conv = state.conversations[action.id];
      if (!conv) return state;
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [action.id]: touch({ ...conv, messages: [] }),
        },
      };
    }

    case "ADD_MESSAGE": {
      const conv = state.conversations[action.conversationId];
      if (!conv) return state;
      const end = action.replaceFrom
        ? conv.messages.findIndex(m=>m.id===action.replaceFrom && m.role==="user")
        : conv.messages.length;
      if(end<0) return state;
      const isFirstUserMessage = action.role === "user" && end === 0;
      const updated: Conversation = touch({
        ...conv,
        title:
          isFirstUserMessage && !conv.manualTitle
            ? deriveTitle(action.content)
            : conv.title,
        messages: [
          ...conv.messages.slice(0,end),
          {
            id: action.messageId,
            role: action.role,
            content: action.content,
            agentContent: action.agentContent,
            createdAt: Date.now(),
            streaming: action.streaming,
            attachments: action.attachments,
          },
        ],
      });
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [action.conversationId]: updated,
        },
      };
    }

    case "APPEND_CHUNK": {
      const conv = state.conversations[action.conversationId];
      if (!conv) return state;
      const msgs = conv.messages;
      const len = msgs.length;
      let msgIdx = -1;
      if (len > 0 && msgs[len - 1].id === action.messageId) {
        msgIdx = len - 1;
      } else {
        msgIdx = msgs.findIndex((m) => m.id === action.messageId);
      }
      if (msgIdx === -1) return state;

      const m = msgs[msgIdx];
      let segments: MessageSegment[] | undefined;

      if (m.segments) {
        segments = [...m.segments];
        const lastSeg = segments[segments.length - 1];
        if (lastSeg && lastSeg.kind === "text") {
          segments[segments.length - 1] = {
            kind: "text",
            text: lastSeg.text + action.chunk,
          };
        } else {
          segments.push({ kind: "text", text: action.chunk });
        }
      }

      const updatedMessages = [...msgs];
      updatedMessages[msgIdx] = {
        ...m,
        content: m.content + action.chunk,
        ...(segments ? { segments } : {}),
      };

      const updated: Conversation = {
        ...conv,
        messages: updatedMessages,
      };
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [action.conversationId]: updated,
        },
      };
    }

    case "APPEND_REASONING": {
      const conv = state.conversations[action.conversationId];
      if (!conv) return state;
      const messages = conv.messages.map((message) => {
        if (message.id !== action.messageId) return message;
        const reasoning =
          message.reasoning_content ?? message.reasoningContent ?? "";
        return {
          ...message,
          reasoningContent: undefined,
          reasoning_content: reasoning + action.chunk,
        };
      });
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [action.conversationId]: { ...conv, messages },
        },
      };
    }

    case "APPEND_PUBLIC_PROGRESS": {
      const conv = state.conversations[action.conversationId];
      if (!conv) return state;
      const summary = action.summary.trim().slice(0, 160);
      if (!summary) return state;
      const messages = conv.messages.map((message) => {
        if (message.id !== action.messageId) return message;
        const existing = message.progressContent ?? "";
        const latest = existing.trimEnd().split("\n").at(-1)?.trim();
        if (latest === summary) return message;
        const next = `${existing.trimEnd()}${existing.trim() ? "\n" : ""}${summary}`;
        return {
          ...message,
          progressContent: next.slice(-12_000),
        };
      });
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [action.conversationId]: { ...conv, messages },
        },
      };
    }

    case "UPDATE_TASK_PLAN": {
      const conv = state.conversations[action.conversationId];
      if (!conv) return state;
      const messages = conv.messages.map((message) =>
        message.id === action.messageId
          ? { ...message, planItems: action.items }
          : message,
      );
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [action.conversationId]: { ...conv, messages },
        },
      };
    }

    case "TOOL_EVENT": {
      const conv = state.conversations[action.conversationId];
      if (!conv) return state;
      const updatedConv: Conversation = {
        ...conv,
        messages: conv.messages.map((m) => {
          if (m.id !== action.messageId) return m;
          const calls = m.toolCalls ? [...m.toolCalls] : [];
          const segments: MessageSegment[] = m.segments
            ? [...m.segments]
            : m.content
              ? [{ kind: "text", text: m.content }]
              : [];
          if (action.tool.status === "done") {
            if (action.tool.memoryHit) {
              return {
                ...m,
                toolCalls: calls.filter((call) => call.id !== action.tool.id),
                segments: segments.filter(
                  (segment) =>
                    segment.kind !== "tool" ||
                    segment.tool.id !== action.tool.id,
                ),
              };
            }
            const idx = [...calls]
              .reverse()
              .findIndex(
                (c) => c.id === action.tool.id && c.status === "running",
              );
            if (idx >= 0) {
              const realIdx = calls.length - 1 - idx;
              const runningTool = calls[realIdx];
              const completedTool = {
                ...runningTool,
                ...action.tool,
                input: { ...runningTool.input, ...action.tool.input },
                command: action.tool.command ?? runningTool.command,
                meta: action.tool.meta ?? runningTool.meta,
                activityLanguage:
                  action.tool.activityLanguage ?? runningTool.activityLanguage,
              };
              calls[realIdx] = completedTool;
              const segIdx = [...segments]
                .reverse()
                .findIndex(
                  (s) =>
                    s.kind === "tool" &&
                    s.tool.id === action.tool.id &&
                    s.tool.status === "running",
                );
              if (segIdx >= 0) {
                const realSeg = segments.length - 1 - segIdx;
                segments[realSeg] = { kind: "tool", tool: completedTool };
              }
              return { ...m, toolCalls: calls, segments };
            }
          }
          calls.push(action.tool);
          segments.push({ kind: "tool", tool: action.tool });
          return { ...m, toolCalls: calls, segments };
        }),
      };

      let changes = state.changes;
      const meta = action.tool.meta;
      if (action.tool.status === "done" && meta && action.repositoryId) {
        const repoId = action.repositoryId;
        const prev = changes[repoId] ?? [];
        const existingIdx = prev.findIndex((c) => c.path === meta.path);
        const entry: FileChange = {
          path: meta.path,
          added: meta.added,
          removed: meta.removed,
          diff: meta.diff,
          updatedAt: Date.now(),
          before: meta.before ?? "",
          existed: meta.existed ?? false,
        };
        let nextList: FileChange[];
        if (existingIdx >= 0) {
          const merged: FileChange = {
            ...entry,
            added: prev[existingIdx].added + meta.added,
            removed: prev[existingIdx].removed + meta.removed,
            before: prev[existingIdx].before,
            existed: prev[existingIdx].existed,
          };
          nextList = [merged, ...prev.filter((_, i) => i !== existingIdx)];
        } else {
          nextList = [entry, ...prev];
        }
        changes = { ...changes, [repoId]: nextList };
      }

      return {
        ...state,
        conversations: {
          ...state.conversations,
          [action.conversationId]: updatedConv,
        },
        changes,
      };
    }

    case "CLEAR_CHANGES": {
      const { [action.repositoryId]: _drop, ...rest } = state.changes;
      return { ...state, changes: rest };
    }

    case "REMOVE_CHANGE": {
      const list = state.changes[action.repositoryId];
      if (!list) return state;
      const next = list.filter((c) => c.path !== action.path);
      return {
        ...state,
        changes: { ...state.changes, [action.repositoryId]: next },
      };
    }

    case "RECORD_CHANGE": {
      const repoId = action.repositoryId;
      const prev = state.changes[repoId] ?? [];
      const c = action.change;
      const existingIdx = prev.findIndex((x) => x.path === c.path);
      let nextList: FileChange[];
      if (existingIdx >= 0) {
        const merged: FileChange = {
          ...c,
          before: prev[existingIdx].before,
          existed: prev[existingIdx].existed,
        };
        nextList = [merged, ...prev.filter((_, i) => i !== existingIdx)];
      } else {
        nextList = [c, ...prev];
      }
      return { ...state, changes: { ...state.changes, [repoId]: nextList } };
    }

    case "CONTEXT_USAGE": {
      const conv = state.conversations[action.conversationId];
      if (!conv) return state;
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [action.conversationId]: {
            ...conv,
            contextUsage: action.usage,
          },
        },
      };
    }

    case "FINISH_MESSAGE": {
      const conv = state.conversations[action.conversationId];
      if (!conv) return state;
      const now = Date.now();
      const updated: Conversation = touch({
        ...conv,
        messages: conv.messages.map((m) => {
          if (m.id !== action.messageId) return m;
          const tokens = Math.max(1, Math.round(m.content.length / 4));
          return {
            ...m,
            streaming: false,
            durationMs: now - m.createdAt,
            tokens,
          };
        }),
      });
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [action.conversationId]: updated,
        },
      };
    }

    case "FAIL_MESSAGE": {
      const conv = state.conversations[action.conversationId];
      if (!conv) return state;
      const updated: Conversation = {
        ...conv,
        messages: conv.messages.map((m) =>
          m.id === action.messageId
            ? { ...m, streaming: false, error: action.error }
            : m,
        ),
      };
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [action.conversationId]: updated,
        },
      };
    }

    case "SYNC_AGENT_SESSIONS": {
      const conversations = { ...state.conversations };
      const repositories = state.repositories.map((repository) => {
        const nextIds = action.payload.repositoryConversationIds[repository.id]?.filter(id=>!state.archived?.[id] && !action.payload.conversations[id]?.closed);
        if (!nextIds) return repository;
        for (const previousId of repository.conversationIds) {
          if (!nextIds.includes(previousId)) delete conversations[previousId];
        }
        for (const id of nextIds) {
          const conversation = action.payload.conversations[id];
          if (conversation) conversations[id] = conversation;
        }
        return { ...repository, conversationIds: [...nextIds] };
      });
      const activeConversationId =
        action.payload.activeConversationId &&
        conversations[action.payload.activeConversationId]
          ? action.payload.activeConversationId
          : state.activeConversationId;
      return { ...state, repositories, conversations, activeConversationId };
    }

    case "SET_CONVERSATION_MESSAGES": {
      const conv = state.conversations[action.conversationId];
      if (!conv) return state;
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [action.conversationId]: {
            ...conv,
            messages: action.messages,
          },
        },
      };
    }

    case "SET_VIEW":
      return { ...state, view: action.view };

    default:
      return state;
  }
}
