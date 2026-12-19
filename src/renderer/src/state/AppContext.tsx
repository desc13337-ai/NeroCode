import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  appReducer,
  loadState,
  newConversation,
  newRepository,
  type AppState,
} from "./index";
import { ARCHIVE_TTL } from "./appReducer";
import { parseState, saveState, STORAGE_KEY } from "./persistence";
import type {
  AgentSessionSnapshot,
  AgentPlanItem,
  Conversation,
  ID,
  MessageSegment,
  ToolCall,
  View,
} from "../domain/types";
import { createId } from "../domain/ids";
import { agentService } from "../services/agentService";
import { projectService } from "../services/projectService";
import { providersService } from "../services/providersService";
import { on as onAppEvent, emit } from "../lib/appEvents";
import { getAccessLevel } from "../lib/agentAccess";
import { getEditMode } from "../lib/agentEditMode";
import { playSound } from "../lib/sounds";
import { terminalKnowledgeContext } from "../lib/terminalKnowledge";

interface AppContextValue {
  state: AppState;
  dispatch: React.Dispatch<import("./appReducer").Action>;
  activeConversation: Conversation | null;
  createConversation: (repositoryId: ID | null) => void;
  selectConversation: (id: ID) => void;
  configureChat:(tools:NonNullable<Conversation["chatTools"]>)=>void;
  closeChat: (id: ID, next: ID | null) => void;
  deleteConversation: (id: ID) => void;
  clearConversation: (id: ID) => void;
  renameConversation: (id: ID, title: string) => void;
  togglePinConversation: (id: ID) => void;
  clearChanges: (repositoryId: ID) => void;
  removeChange: (repositoryId: ID, path: string) => void;
  recordChange: (
    repositoryId: ID,
    change: import("../domain/types").FileChange,
  ) => void;
  stopMessage: () => void;
  openProject: () => Promise<void>;
  openProjectFromFolder: (
    repository: import("../domain/types").Repository,
  ) => void;
  selectProject: (id: ID) => void;
  deleteProject: (id: ID) => void;
  renameProject: (id: ID, name: string) => void;
  togglePinProject: (id: ID) => void;
  revealProject: (id: ID) => void;
  setView: (view: View) => void;
  goBack: () => void;
  goForward: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  sendMessage: (
    content: string,
    attachments?: import("../domain/types").Attachment[],
    agentContent?: string,
    webEnabled?: boolean,
    visibleUserMessage?: boolean,
    replaceFrom?: ID,
  ) => void;
  continueAgent: (agentContent: string) => void;
  // Conversations with an agent request in flight. The sidebar only receives
  // conversation metadata (no messages), so it needs this to show activity.
  runningConversationIds: ID[];
}

const AppContext = createContext<AppContextValue | null>(null);

type IdleCapableWindow = Window & {
  requestIdleCallback?: (
    callback: () => void,
    options?: { timeout: number },
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
};

const LOCAL_SAVE_DELAY_MS = 800;

function withRunning(ids: ID[], id: ID): ID[] {
  return ids.includes(id) ? ids : [...ids, id];
}

function withoutRunning(ids: ID[], id: ID): ID[] {
  return ids.includes(id) ? ids.filter((item) => item !== id) : ids;
}

function planItemsFromTool(input: Record<string, unknown>): AgentPlanItem[] {
  if (!Array.isArray(input.tasks)) return [];
  const seen = new Set<string>();
  const items: AgentPlanItem[] = [];
  for (const value of input.tasks.slice(0, 8)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const record = value as Record<string, unknown>;
    const label = String(record.label ?? "")
      .trim()
      .slice(0, 120);
    const status = String(record.status ?? "pending");
    if (!label || !["pending", "in_progress", "completed"].includes(status))
      continue;
    const rawId = String(record.id ?? items.length + 1)
      .trim()
      .slice(0, 64);
    const id = rawId && !seen.has(rawId) ? rawId : `step-${items.length + 1}`;
    seen.add(id);
    items.push({
      id,
      label,
      status: status as AgentPlanItem["status"],
    });
  }
  const unfinished = items.filter((item) => item.status !== "completed");
  const active = items.filter((item) => item.status === "in_progress");
  if (unfinished.length > 0 && active.length !== 1) return [];
  if (unfinished.length === 0 && active.length > 0) return [];
  return items;
}

function hasStreamingMessage(state: AppState): boolean {
  return Object.values(state.conversations).some((conversation) => {
    const messages = conversation.messages;
    return Boolean(messages?.[messages.length - 1]?.streaming);
  });
}

function streamFlushInterval(totalChars: number): number {
  if (totalChars < 8_000) return 32;
  if (totalChars < 40_000) return 44;
  if (totalChars < 120_000) return 50;
  if (totalChars < 300_000) return 52;
  return 72;
}

const DISK_TOOL_RESULT_CHARS = 120_000;
const DISK_TOOL_DIFF_CHARS = 400_000;
const DISK_TOOL_INPUT_CHARS = 20_000;
const DISK_REASONING_CHARS = 100_000;
const DISK_IMAGE_DATA_URL_CHARS = 5_000_000;

function clippedForDisk(
  value: string | undefined,
  maxChars: number,
  label: string,
): string | undefined {
  if (!value || value.length <= maxChars) return value;
  const marker = `\n\n[${label}: ${value.length - maxChars} characters omitted]\n\n`;
  const available = Math.max(0, maxChars - marker.length);
  const head = Math.ceil(available * 0.65);
  const tail = available - head;
  return `${value.slice(0, head)}${marker}${tail > 0 ? value.slice(-tail) : ""}`;
}

function compactToolInputForDisk(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const compact: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (
      value === null ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      compact[key] = value;
      continue;
    }
    if (typeof value === "string") {
      compact[key] = clippedForDisk(
        value,
        DISK_TOOL_INPUT_CHARS,
        `${key} compacted`,
      );
      continue;
    }
    try {
      const encoded = JSON.stringify(value);
      compact[key] =
        typeof encoded === "string" && encoded.length <= DISK_TOOL_INPUT_CHARS
          ? value
          : `[large ${key} value omitted from disk history]`;
    } catch {
      compact[key] = `[unserializable ${key} value omitted from disk history]`;
    }
  }
  return compact;
}

function compactToolForDisk(tool: ToolCall): ToolCall {
  return {
    ...tool,
    input: compactToolInputForDisk(tool.input),
    result: clippedForDisk(
      tool.result,
      DISK_TOOL_RESULT_CHARS,
      "tool result compacted",
    ),
    image:
      tool.image && tool.image.length <= DISK_IMAGE_DATA_URL_CHARS
        ? tool.image
        : undefined,
    meta: tool.meta
      ? {
          ...tool.meta,
          diff:
            clippedForDisk(
              tool.meta.diff,
              DISK_TOOL_DIFF_CHARS,
              "diff compacted",
            ) ?? "",
          before: undefined,
          after: undefined,
        }
      : undefined,
  };
}

function messagesForDisk(
  messages: Conversation["messages"],
): Conversation["messages"] {
  return messages.map((message, index) => {
    const keepImages = index >= messages.length - 4;
    const attachments = message.attachments?.map((attachment) => {
      const keepData =
        attachment.mimeType.startsWith("image/") &&
        keepImages &&
        attachment.dataUrl.length <= DISK_IMAGE_DATA_URL_CHARS;
      return keepData || !attachment.dataUrl
        ? attachment
        : { ...attachment, dataUrl: "" };
    });
    const reasoning = message.reasoning_content ?? message.reasoningContent;
    return {
      ...message,
      attachments,
      reasoningContent: undefined,
      reasoning_content: clippedForDisk(
        reasoning,
        DISK_REASONING_CHARS,
        "reasoning compacted",
      ),
      toolCalls: message.toolCalls?.map(compactToolForDisk),
      segments: message.segments?.map((segment): MessageSegment =>
        segment.kind === "tool"
          ? { kind: "tool", tool: compactToolForDisk(segment.tool) }
          : segment,
      ),
    };
  });
}

export function AppProvider({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  const [state, dispatch] = useReducer(appReducer, undefined, loadState);
  const disposers = useRef<Map<string, () => void>>(new Map());
  const activeRequests = useRef<Map<string, string>>(new Map());
  // activeRequests is a ref, so it cannot drive rendering. Mirror it in state
  // so the sessions sidebar can react while a request is in flight.
  const [runningConversationIds, setRunningConversationIds] = useState<ID[]>(
    [],
  );

  const [back, setBack] = useState<View[]>([]);
  const [forward, setForward] = useState<View[]>([]);
  const skipHistory = useRef(false);
  const prevView = useRef<View>(state.view);

  useEffect(() => {
    if (skipHistory.current) {
      skipHistory.current = false;
      prevView.current = state.view;
      return;
    }
    if (state.view !== prevView.current) {
      setBack((b) => [...b, prevView.current]);
      setForward([]);
      prevView.current = state.view;
    }
  }, [state.view]);

  const goBack = useCallback(() => {
    setBack((b) => {
      if (b.length === 0) return b;
      const next = b.slice(0, -1);
      const target = b[b.length - 1];
      setForward((f) => [...f, prevView.current]);
      skipHistory.current = true;
      dispatch({ type: "SET_VIEW", view: target });
      return next;
    });
  }, []);

  const goForward = useCallback(() => {
    setForward((f) => {
      if (f.length === 0) return f;
      const next = f.slice(0, -1);
      const target = f[f.length - 1];
      setBack((b) => [...b, prevView.current]);
      skipHistory.current = true;
      dispatch({ type: "SET_VIEW", view: target });
      return next;
    });
  }, []);

  const stateRef = useRef(state);
  stateRef.current = state;
  useEffect(() => {
    if (hasStreamingMessage(state)) return;
    const idleWindow = window as IdleCapableWindow;
    let idleHandle: number | null = null;
    const delayHandle = window.setTimeout(() => {
      if (idleWindow.requestIdleCallback) {
        idleHandle = idleWindow.requestIdleCallback(() => saveState(state), {
          timeout: 1_500,
        });
      } else {
        saveState(state);
      }
    }, LOCAL_SAVE_DELAY_MS);
    return () => {
      window.clearTimeout(delayHandle);
      if (idleHandle !== null) idleWindow.cancelIdleCallback?.(idleHandle);
    };
  }, [state]);

  useEffect(() => {
    const flushBeforeUnload = (): void => saveState(stateRef.current);
    const flushWhenHidden = (): void => {
      if (
        document.visibilityState === "hidden" &&
        !hasStreamingMessage(stateRef.current)
      ) {
        saveState(stateRef.current);
      }
    };
    window.addEventListener("beforeunload", flushBeforeUnload);
    document.addEventListener("visibilitychange", flushWhenHidden);
    return () => {
      window.removeEventListener("beforeunload", flushBeforeUnload);
      document.removeEventListener("visibilitychange", flushWhenHidden);
    };
  }, []);

  // The localStorage snapshot contains only the latest ten messages.
  // Never write a snapshot over the full disk history during startup.
  const loadedDiskConversationsRef = useRef(new Set<string>());
  const savedMessages = useRef(new Map<string, Conversation["messages"]>());
  useEffect(() => {
    if (!window.api?.chats) return;
    for (const id of loadedDiskConversationsRef.current) {
      const messages = state.conversations[id]?.messages ?? state.archived?.[id]?.messages;
      if (!messages) {
        loadedDiskConversationsRef.current.delete(id);
        savedMessages.current.delete(id);
        continue;
      }
      if (
        !messages.length ||
        messages === savedMessages.current.get(id) ||
        messages.at(-1)?.streaming || messages.some((m) => m.streaming)
      )
        continue;
      savedMessages.current.set(id, messages);
      void window.api.chats.save(id, messagesForDisk(messages)).then((ok) => {
        if (!ok && savedMessages.current.get(id) === messages)
          savedMessages.current.delete(id);
      });
    }
  }, [state.conversations,state.archived]);

  useEffect(() => {
    const activeId = state.activeConversationId;
    if (!activeId || !window.api?.chats) return;
    let cancelled = false;

    void window.api.chats.load(activeId).then((fullMessages) => {
      if (cancelled) return;
      loadedDiskConversationsRef.current.add(activeId);
      const msgs = fullMessages as import("../domain/types").ChatMessage[];
      const currentConv = stateRef.current.conversations[activeId];
      if (Array.isArray(msgs) && msgs.length > 0) {
        if (
          !currentConv ||
          !currentConv.messages ||
          (msgs.length >= currentConv.messages.length &&
            !currentConv.messages.some((m) => m.streaming) &&
            !savedMessages.current.has(activeId))
        ) {
          console.log(
            `[chats] Loaded full history from disk for ${activeId} (${msgs.length} messages)`,
          );
          savedMessages.current.set(activeId, msgs);
          dispatch({
            type: "SET_CONVERSATION_MESSAGES",
            conversationId: activeId,
            messages: msgs,
          });
        }
      } else if (
        currentConv &&
        currentConv.messages &&
        currentConv.messages.length > 0
      ) {
        void window.api.chats.save(activeId, currentConv.messages);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [state.activeConversationId]);

  useEffect(() => {
    const syncFromStorage = (event: StorageEvent): void => {
      if (event.key !== STORAGE_KEY || hasStreamingMessage(stateRef.current)) {
        return;
      }
      const incoming = parseState(event.newValue);
      if (incoming) {
        dispatch({ type: "SYNC_EXTERNAL_STATE", payload: incoming });
      }
    };
    window.addEventListener("storage", syncFromStorage);
    return () => window.removeEventListener("storage", syncFromStorage);
  }, []);

  useEffect(() => {
    const map = disposers.current;
    return () => {
      map.forEach((dispose) => dispose());
      map.clear();
    };
  }, []);

  useEffect(() => {
    const unsub = window.api.app.onAgentSessions((payload) => {
      dispatch({
        type: "SYNC_AGENT_SESSIONS",
        payload: payload as AgentSessionSnapshot,
      });
    });
    return () => {
      if (typeof unsub === "function") unsub();
    };
  }, []);

  useEffect(() => {
    return onAppEvent("changes:remove", ({ path }) => {
      const repoId = state.activeRepositoryId;
      if (!repoId) return;
      const repoPath = state.repositories.find((r) => r.id === repoId)?.path;
      const rel =
        repoPath && path.startsWith(repoPath)
          ? path.slice(repoPath.length).replace(/^[\\/]/, "")
          : path;
      dispatch({ type: "REMOVE_CHANGE", repositoryId: repoId, path: rel });
      dispatch({ type: "REMOVE_CHANGE", repositoryId: repoId, path });
    });
  }, [state.activeRepositoryId, state.repositories]);

  useEffect(() => {
    return onAppEvent("github:auth", () => {
      void window.api.github.getAuth().then((auth) => {
        if (auth.connected) return;
        const active = state.repositories.find(
          (r) => r.id === state.activeRepositoryId,
        );
        if (active?.source !== "github") return;
        const fallback = state.repositories.find(
          (r) => r.id !== active.id && r.source !== "github",
        );
        if (fallback) dispatch({ type: "SELECT_PROJECT", id: fallback.id });
      });
    });
  }, [state.repositories, state.activeRepositoryId]);

  useEffect(() => {
    const active = state.repositories.find(
      (repository) => repository.id === state.activeRepositoryId,
    );
    if (!active?.path || active.source === "ssh") return;
    const rootPath = active.path;
    let cancelled = false;
    void window.api.skills.sync(rootPath).then(() => {
      if (!cancelled) emit("fs:changed", { root: rootPath });
    });
    return () => {
      cancelled = true;
    };
  }, [state.activeRepositoryId, state.repositories]);

  const activeConversation = state.activeConversationId
    ? (state.conversations[state.activeConversationId] ?? null)
    : null;

  const metaCache = useRef<
    Map<string, { meta: Conversation; raw: Conversation }>
  >(new Map());
  const prevMetaMapRef = useRef<Record<string, Conversation>>({});

  const conversationsMetaMap = useMemo(() => {
    const next: Record<string, Conversation> = {};
    const cache = metaCache.current;
    const prevMap = prevMetaMapRef.current;
    let changed = false;

    const currentKeys = Object.keys(state.conversations);
    const prevKeys = Object.keys(prevMap);
    if (currentKeys.length !== prevKeys.length) {
      changed = true;
    }

    for (const [id, conv] of Object.entries(state.conversations)) {
      const cached = cache.get(id);
      if (
        cached &&
        cached.raw.chatTools===conv.chatTools && cached.raw.closed === conv.closed &&
        cached.raw.title === conv.title &&
        cached.raw.repositoryId === conv.repositoryId &&
        cached.raw.repositoryPath === conv.repositoryPath &&
        cached.raw.updatedAt === conv.updatedAt &&
        cached.raw.pinned === conv.pinned &&
        cached.raw.contextUsage === conv.contextUsage
      ) {
        next[id] = cached.meta;
      } else {
        const { messages: _m, ...metaOnly } = conv;
        const metaObj = {
          ...metaOnly,
          messages: cached ? cached.meta.messages : [],
        } as Conversation;
        cache.set(id, { meta: metaObj, raw: conv });
        next[id] = metaObj;
      }

      if (prevMap[id] !== next[id]) {
        changed = true;
      }
    }

    if (cache.size > currentKeys.length) {
      for (const key of Array.from(cache.keys())) {
        if (!state.conversations[key]) cache.delete(key);
      }
    }

    if (!changed && prevKeys.length === currentKeys.length) {
      return prevMap;
    }

    prevMetaMapRef.current = next;
    return next;
  }, [state.conversations]);

  useEffect(()=>{
    function expire(){
      for(const chat of Object.values(stateRef.current.archived??{})){
        if(Date.now()-chat.archivedAt<ARCHIVE_TTL)continue;
        void window.api.chats.delete(chat.id).then(ok=>{
          if(ok)dispatch({type:"PURGE_CHAT",id:chat.id});
        });
      }
    }
    expire();
    const timer=setInterval(expire,60000);
    return ()=>clearInterval(timer);
  },[]);
  const stateMeta = useMemo<AppState>(() => {
    return {
      repositories: state.repositories,
      conversations: conversationsMetaMap,
      archived:state.archived,
      activeRepositoryId: state.activeRepositoryId,
      activeConversationId: state.activeConversationId,
      view: state.view,
      changes: state.changes,
    };
  }, [
    state.repositories,
    conversationsMetaMap,
    state.archived,
    state.activeRepositoryId,
    state.activeConversationId,
    state.view,
    state.changes,
  ]);

  const activeConversationMeta = state.activeConversationId
    ? (conversationsMetaMap[state.activeConversationId] ?? null)
    : null;

  const sendMessage = useCallback(
    (
      content: string,
      attachments?: import("../domain/types").Attachment[],
      agentContent?: string,
      webEnabled = false,
      visibleUserMessage = true,
      replaceFrom?: ID,
    ): void => {
      const currentState = stateRef.current;
      const trimmed = content.trim();
      const requestedAgentContent = (agentContent ?? trimmed).trim();
      if (
        !trimmed &&
        !requestedAgentContent &&
        (!attachments || attachments.length === 0)
      )
        return;

      let conversationId = currentState.activeConversationId;
      let baseMessages: Conversation["messages"] = [];

      if (conversationId && currentState.conversations[conversationId]) {
        baseMessages = currentState.conversations[conversationId].messages;
      } else {
        const repositoryId =
          currentState.activeRepositoryId ??
          currentState.repositories[0]?.id ??
          null;
        const repositoryPath = repositoryId
          ? (currentState.repositories.find((r) => r.id === repositoryId)
              ?.path ?? null)
          : null;
        const conv = newConversation(repositoryId, repositoryPath);
        conversationId = conv.id;
        dispatch({ type: "ADD_CONVERSATION", conversation: conv });
      }

      const targetId = conversationId;

      if (replaceFrom) {
        const index = baseMessages.findIndex(m => m.id === replaceFrom && m.role === "user");
        if (index < 0 || activeRequests.current.has(targetId)) return;
        baseMessages = baseMessages.slice(0,index);
      }
      const previousRequestId = activeRequests.current.get(targetId);
      if (previousRequestId) {
        window.api.agent.abort(previousRequestId);
        disposers.current.get(previousRequestId)?.();
        disposers.current.delete(previousRequestId);
        activeRequests.current.delete(targetId);
        const previousLast = baseMessages[baseMessages.length - 1];
        if (previousLast?.streaming) {
          dispatch({
            type: "FINISH_MESSAGE",
            conversationId: targetId,
            messageId: previousLast.id,
          });
        }
      }

      const userMessageId = createId("msg_");
      const assistantMessageId = createId("msg_");

      if (visibleUserMessage) {
        dispatch({
          type: "ADD_MESSAGE",
          conversationId: targetId,
          messageId: userMessageId,
          replaceFrom,
          role: "user",
          content: trimmed,
          agentContent:
            requestedAgentContent !== trimmed
              ? requestedAgentContent
              : undefined,
          attachments:
            attachments && attachments.length ? attachments : undefined,
        });
      }
      dispatch({
        type: "ADD_MESSAGE",
        conversationId: targetId,
        messageId: assistantMessageId,
        role: "assistant",
        content: "",
        streaming: true,
      });

      const repo = currentState.repositories.find(
        (r) => r.id === (currentState.activeRepositoryId ?? ""),
      );
      const cwd = repo?.path ?? null;
      const terminalContext = terminalKnowledgeContext(cwd);
      const effectiveAgentContent = terminalContext
        ? `${requestedAgentContent}\n\n${terminalContext}`
        : requestedAgentContent;

      const history = [
        ...baseMessages.map((m) => ({ ...m })),
        {
          id: userMessageId,
          role: "user" as const,
          content: trimmed,
          agentContent: effectiveAgentContent,
          createdAt: Date.now(),
          attachments:
            attachments && attachments.length ? attachments : undefined,
        },
      ];

      const requestId = createId("req_");
      const access = getAccessLevel();
      const editMode = getEditMode();

      const pendingChunks = new Map<string, string>();
      const pendingReasoningChunks = new Map<string, string>();
      let chunkTimer: ReturnType<typeof setTimeout> | null = null;
      let lastFlushTime = 0;
      let streamedChars = 0;

      const flushChunks = (): void => {
        if (chunkTimer !== null) {
          clearTimeout(chunkTimer);
          chunkTimer = null;
        }
        if (pendingChunks.size === 0 && pendingReasoningChunks.size === 0)
          return;
        pendingChunks.forEach((chunk, msgId) => {
          if (chunk) {
            dispatch({
              type: "APPEND_CHUNK",
              conversationId: targetId,
              messageId: msgId,
              chunk,
            });
          }
        });
        pendingChunks.clear();
        pendingReasoningChunks.forEach((chunk, msgId) => {
          if (chunk) {
            dispatch({
              type: "APPEND_REASONING",
              conversationId: targetId,
              messageId: msgId,
              chunk,
            });
          }
        });
        pendingReasoningChunks.clear();
        lastFlushTime = performance.now();
      };

      const scheduleChunkFlush = (): void => {
        if (chunkTimer !== null) return;
        const elapsed = performance.now() - lastFlushTime;
        const waitMs = Math.max(
          0,
          streamFlushInterval(streamedChars) - elapsed,
        );
        chunkTimer = setTimeout(() => {
          chunkTimer = null;
          flushChunks();
        }, waitMs);
      };

      const dispose = agentService.send(
        requestId,
        history,
        cwd,
        access,
        editMode,
        currentState.conversations[targetId]?.chatTools?.web??webEnabled,
        currentState.conversations[targetId]?.chatTools,
        {
          onChunk: (chunk) => {
            streamedChars += chunk.length;
            const prev = pendingChunks.get(assistantMessageId) ?? "";
            pendingChunks.set(assistantMessageId, prev + chunk);
            scheduleChunkFlush();
          },
          onReasoning: (chunk) => {
            streamedChars += chunk.length;
            const prev = pendingReasoningChunks.get(assistantMessageId) ?? "";
            pendingReasoningChunks.set(assistantMessageId, prev + chunk);
            scheduleChunkFlush();
          },
          onContextUsage: (usage) => {
            flushChunks();
            dispatch({
              type: "CONTEXT_USAGE",
              conversationId: targetId,
              usage,
            });
          },
          onAborted: () => {
            flushChunks();
            dispatch({
              type: "FINISH_MESSAGE",
              conversationId: targetId,
              messageId: assistantMessageId,
            });
            disposers.current.get(requestId)?.();
            disposers.current.delete(requestId);
            if (activeRequests.current.get(targetId) === requestId) {
              activeRequests.current.delete(targetId);
            }
            setRunningConversationIds((prev) => withoutRunning(prev, targetId));
          },
          onTool: (tool) => {
            flushChunks();
            if (tool.name === "update_plan" && tool.status === "done" && !tool.result?.startsWith("Error:")) {
              const items = planItemsFromTool(tool.input);
              if (items.length >= 1) {
                dispatch({
                  type: "UPDATE_TASK_PLAN",
                  conversationId: targetId,
                  messageId: assistantMessageId,
                  items,
                });
              }
            }
            if (tool.name === "report_progress" && tool.status === "running") {
              const summary =
                typeof tool.input?.summary === "string"
                  ? tool.input.summary.trim()
                  : "";
              if (summary) {
                dispatch({
                  type: "APPEND_PUBLIC_PROGRESS",
                  conversationId: targetId,
                  messageId: assistantMessageId,
                  summary,
                });
              }
            }
            dispatch({
              type: "TOOL_EVENT",
              conversationId: targetId,
              messageId: assistantMessageId,
              repositoryId: currentState.activeRepositoryId ?? null,
              tool,
            });
            if (tool.status === "done" && tool.mutated) {
              const meta = tool.meta;
              if (
                meta?.path &&
                (tool.name === "edit_file" || tool.name === "write_file")
              ) {
                const rel = meta.path;
                const absPath =
                  cwd && !/^([a-zA-Z]:[\\/]|\/|ssh:\/\/)/.test(rel)
                    ? `${cwd}${cwd.includes("\\") ? "\\" : "/"}${rel.replace(/[\\/]/g, cwd.includes("\\") ? "\\" : "/")}`
                    : rel;
                emit("editor:agentEdit", {
                  path: absPath,
                  before: meta.before,
                  after: meta.after,
                });
              }
            }
          },
          onDone: () => {
            flushChunks();
            dispatch({
              type: "FINISH_MESSAGE",
              conversationId: targetId,
              messageId: assistantMessageId,
            });
            disposers.current.get(requestId)?.();
            disposers.current.delete(requestId);
            if (activeRequests.current.get(targetId) === requestId) {
              activeRequests.current.delete(targetId);
            }
            setRunningConversationIds((prev) => withoutRunning(prev, targetId));
            void providersService.refresh();
            void playSound("success");
          },
          onError: (message) => {
            flushChunks();
            dispatch({
              type: "FAIL_MESSAGE",
              conversationId: targetId,
              messageId: assistantMessageId,
              error: message,
            });
            disposers.current.get(requestId)?.();
            disposers.current.delete(requestId);
            if (activeRequests.current.get(targetId) === requestId) {
              activeRequests.current.delete(targetId);
            }
            setRunningConversationIds((prev) => withoutRunning(prev, targetId));
            void providersService.refresh();
          },
        },
      );
      disposers.current.set(requestId, dispose);
      activeRequests.current.set(targetId, requestId);
      setRunningConversationIds((prev) => withRunning(prev, targetId));
    },
    [],
  );

  const continueAgent = useCallback(
    (agentContent: string): void => {
      sendMessage("", undefined, agentContent, false, false);
    },
    [sendMessage],
  );

  const stopMessage = useCallback((): void => {
    const currentState = stateRef.current;
    const targetId = currentState.activeConversationId;
    if (!targetId) return;
    const requestId = activeRequests.current.get(targetId);
    const conv = currentState.conversations[targetId];
    const last = conv?.messages[conv.messages.length - 1];
    if (!requestId && !last?.streaming) return;
    if (requestId) {
      window.api.agent.abort(requestId);
      disposers.current.get(requestId)?.();
      disposers.current.delete(requestId);
      activeRequests.current.delete(targetId);
    }
    if (last?.streaming) {
      dispatch({
        type: "FINISH_MESSAGE",
        conversationId: targetId,
        messageId: last.id,
      });
    }
    setRunningConversationIds((prev) => withoutRunning(prev, targetId));
    void playSound("stopped");
  }, []);

  const openProject = useCallback(async (): Promise<void> => {
    const picked = await projectService.openDialog();
    if (!picked) return;
    const repo = newRepository(picked.name, picked.path);
    dispatch({ type: "OPEN_PROJECT", repository: repo });
  }, []);

  const revealProject = useCallback((id: ID): void => {
    const repo = stateRef.current.repositories.find((r) => r.id === id);
    if (repo?.path) void projectService.reveal(repo.path);
  }, []);

  const createConversation = useCallback((repositoryId: ID | null) => {
    dispatch({ type: "CREATE_CONVERSATION", repositoryId });
  }, []);

  const selectConversation = useCallback((id: ID) => {
    dispatch({ type: "SELECT_CONVERSATION", id });
  }, []);

  const configureChat=useCallback((tools:NonNullable<Conversation["chatTools"]>)=>{
    const current=stateRef.current
    if(current.activeConversationId){
      dispatch({type:"CHAT_TOOLS",id:current.activeConversationId,tools})
    }else{
      const repo=current.repositories.find(r=>r.id===current.activeRepositoryId)
      dispatch({type:"ADD_CONVERSATION",conversation:{...newConversation(repo?.id??null,repo?.path??null),chatTools:tools}})
    }
  },[])
  const closeChat = useCallback(
    (id: ID, next: ID | null) => {if(!activeRequests.current.has(id)) dispatch({ type: "CLOSE_CHAT", id, next });},
    [],
  );
  const deleteConversation = useCallback((id: ID) => {
    if(activeRequests.current.has(id)) return;
    dispatch({ type: "DELETE_CONVERSATION", id });

  }, []);

  const clearConversation = useCallback((id: ID) => {
    dispatch({ type: "CLEAR_CONVERSATION", id });
    if (window.api?.chats) {
      void window.api.chats.save(id, []);
    }
  }, []);

  const renameConversation = useCallback((id: ID, title: string) => {
    dispatch({ type: "RENAME_CONVERSATION", id, title });
  }, []);

  const togglePinConversation = useCallback((id: ID) => {
    dispatch({ type: "TOGGLE_PIN_CONVERSATION", id });
  }, []);

  const clearChanges = useCallback((repositoryId: ID) => {
    dispatch({ type: "CLEAR_CHANGES", repositoryId });
  }, []);

  const removeChange = useCallback((repositoryId: ID, path: string) => {
    dispatch({ type: "REMOVE_CHANGE", repositoryId, path });
  }, []);

  const recordChange = useCallback(
    (repositoryId: ID, change: import("../domain/types").FileChange) => {
      dispatch({ type: "RECORD_CHANGE", repositoryId, change });
    },
    [],
  );

  const openProjectFromFolder = useCallback(
    (repository: import("../domain/types").Repository) => {
      dispatch({ type: "OPEN_PROJECT", repository });
    },
    [],
  );

  const selectProject = useCallback((id: ID) => {
    dispatch({ type: "SELECT_PROJECT", id });
  }, []);

  const deleteProject = useCallback((id: ID) => {
    if(stateRef.current.repositories.find(r=>r.id===id)?.conversationIds.some(cid=>activeRequests.current.has(cid)))return;
    dispatch({ type: "DELETE_PROJECT", id });
  }, []);

  const renameProject = useCallback((id: ID, name: string) => {
    dispatch({ type: "RENAME_PROJECT", id, name });
  }, []);

  const togglePinProject = useCallback((id: ID) => {
    dispatch({ type: "TOGGLE_PIN_PROJECT", id });
  }, []);

  const setView = useCallback((view: View) => {
    dispatch({ type: "SET_VIEW", view });
  }, []);

  const value = useMemo<AppContextValue>(() => {
    return {
      state: stateMeta,
      dispatch,
      activeConversation: activeConversationMeta,
      createConversation,
      selectConversation,
      configureChat,closeChat,
      deleteConversation,
      clearConversation,
      renameConversation,
      togglePinConversation,
      clearChanges,
      removeChange,
      recordChange,
      stopMessage,
      openProject,
      openProjectFromFolder,
      selectProject,
      deleteProject,
      renameProject,
      togglePinProject,
      revealProject,
      setView,
      goBack,
      goForward,
      canGoBack: back.length > 0,
      canGoForward: forward.length > 0,
      sendMessage,
      continueAgent,
      runningConversationIds,
    };
  }, [
    stateMeta,
    activeConversationMeta,
    createConversation,
    selectConversation,
    configureChat,closeChat,
    deleteConversation,
    clearConversation,
    renameConversation,
    togglePinConversation,
    clearChanges,
    removeChange,
    recordChange,
    stopMessage,
    openProject,
    openProjectFromFolder,
    selectProject,
    deleteProject,
    renameProject,
    togglePinProject,
    revealProject,
    setView,
    goBack,
    goForward,
    back.length,
    forward.length,
    sendMessage,
    continueAgent,
    runningConversationIds,
  ]);

  return (
    <AppContext.Provider value={value}>
      <AppActiveConversationContext.Provider value={activeConversation}>
        {children}
      </AppActiveConversationContext.Provider>
    </AppContext.Provider>
  );
}

const AppActiveConversationContext = createContext<Conversation | null>(null);

export function useActiveConversation(): Conversation | null {
  return useContext(AppActiveConversationContext);
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
