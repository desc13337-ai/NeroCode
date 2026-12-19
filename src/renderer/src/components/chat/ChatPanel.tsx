import {Greeting} from "../../Profile"
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useApp, useActiveConversation } from "../../state/AppContext";
import { useT } from "../../i18n";
import { on as onAppEvent } from "../../lib/appEvents";
import { MessageItem } from "./MessageItem";
import { NewSession } from "../center/NewSession";
import { SessionTabs } from "./SessionTabs";
import { McpModal } from "../mcp/McpModal";
import "./ChatPanel.css";
import {
  rememberTerminalExecution,
  terminalKnowledgeContext,
} from "../../lib/terminalKnowledge";

const INITIAL_VISIBLE_MESSAGES = 30;
const MESSAGE_PAGE_SIZE = 30;

function ChatPanelBase({
  centerEmpty = false,
  hideTabs = false,
  suspended = false,
}: {
  centerEmpty?: boolean;
  hideTabs?: boolean;
  suspended?: boolean;
} = {}): JSX.Element {
  const { sendMessage, continueAgent, stopMessage, state } = useApp();
  const activeConversation = useActiveConversation();
  const t = useT();
  const scrollRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [messageWindow, setMessageWindow] = useState({
    conversationId: activeConversation?.id ?? null,
    count: INITIAL_VISIBLE_MESSAGES,
  });
  const pinnedToBottomRef = useRef(true);
  const scrollFrameRef = useRef<number | null>(null);
  const contentResizeFrameRef = useRef<number | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadingOlderRef = useRef(false);

  useEffect(() => {
    return onAppEvent("mcp:open", () => setMcpOpen(true));
  }, []);

  const continueAgentRef = useRef(continueAgent);
  continueAgentRef.current = continueAgent;

  useEffect(() => {
    const seen = new Set<string>();
    return onAppEvent("terminal:result", (res) => {
      if (seen.has(res.runId)) return;
      seen.add(res.runId);
      if (res.timedOut) return;
      rememberTerminalExecution({ ...res, finishedAt: Date.now() });
      const code = res.exitCode === null ? "unknown" : String(res.exitCode);
      const output = res.output.trim() || "(no output)";
      const detail =
        `An integrated-terminal command started from the Run button has finished. ` +
        `This is an internal execution event, not a new user message. Inspect the ` +
        `debug trace below and continue the existing task without asking the user to ` +
        `paste or explain the output. Do NOT run the same command again yourself.\n\n` +
        `Command: ${res.command}\n` +
        `Working directory: ${res.cwd ?? "(unknown)"}\n` +
        `Exit code: ${code}\n\n` +
        `Terminal output:\n\`\`\`\n${output}\n\`\`\`\n\n` +
        (res.ok
          ? `The command SUCCEEDED. Briefly tell the user what the trace confirms, then ` +
            `continue the original task from the exact point where you paused. If another ` +
            `terminal command is needed, provide it with propose_command and pause for Run. ` +
            `If verification is complete, give one short final verdict.`
          : `The command FAILED. Do this now, in order:\n` +
            `1. Read the output and name the real root cause in one short sentence.\n` +
            `2. If the cause is wrong directory, missing dependency or a typo in the ` +
            `command itself, do not edit code — give the corrected command as a command ` +
            `block instead.\n` +
            `3. If the cause is in the project, open the exact files from the trace, fix ` +
            `them properly, then propose the same command again so the user can re-run it.\n` +
            `Report briefly: what broke, why, what you changed.`) +
        `\n\n${terminalKnowledgeContext(res.projectRoot)}`;
      continueAgentRef.current(detail);
    });
  }, []);

  const [editing,setEditing]=useState<string|null>(null);
  useEffect(()=>setEditing(null),[activeConversation?.id]);
  const allMessages=activeConversation?.messages ?? [];
  const editIndex=editing ? allMessages.findIndex(m=>m.id===editing) : -1;
  const messages=editIndex<0 ? allMessages : allMessages.slice(0,editIndex+1);
  const activeConversationId = activeConversation?.id ?? null;
  const visibleMessageCount =
    messageWindow.conversationId === activeConversationId
      ? messageWindow.count
      : INITIAL_VISIBLE_MESSAGES;
  const hiddenMessageCount = Math.max(0, messages.length - visibleMessageCount);
  const visibleMessages = useMemo(
    () => messages.slice(hiddenMessageCount),
    [messages, hiddenMessageCount],
  );
  const showHero = !activeConversation || messages.length === 0;
  const lastLen = messages.length;
  const last = messages[messages.length - 1];
  const lastContent = last?.content.length ?? 0;
  const lastSegCount = last?.segments?.length ?? 0;
  const lastToolCount = last?.toolCalls?.length ?? 0;
  const streaming = Boolean(
    last && last.role === "assistant" && last.streaming,
  );

  const scrollToBottom = useCallback((instant = false) => {
    pinnedToBottomRef.current = true;
    const el = scrollRef.current;
    if (!el) return;

    const doScroll = () => {
      const currentEl = scrollRef.current;
      if (!currentEl) return;
      currentEl.scrollTop = currentEl.scrollHeight;
    };

    doScroll();
    if (instant) {
      try {
        el.scrollTo({
          top: el.scrollHeight,
          behavior: "instant" as ScrollBehavior,
        });
      } catch {
        doScroll();
      }
    }
    if (scrollFrameRef.current !== null) {
      cancelAnimationFrame(scrollFrameRef.current);
    }
    scrollFrameRef.current = requestAnimationFrame(() => {
      doScroll();
      scrollFrameRef.current = requestAnimationFrame(() => {
        doScroll();
        scrollFrameRef.current = null;
      });
    });
  }, []);

  useLayoutEffect(() => {
    setMessageWindow({
      conversationId: activeConversationId,
      count: INITIAL_VISIBLE_MESSAGES,
    });
    pinnedToBottomRef.current = true;
    scrollToBottom(true);
    const t1 = window.setTimeout(() => scrollToBottom(true), 0);
    const t2 = window.setTimeout(() => scrollToBottom(true), 60);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [activeConversationId, scrollToBottom]);

  const view = state.view;
  useLayoutEffect(() => {
    if (!suspended && view === "chat") {
      pinnedToBottomRef.current = true;
      scrollToBottom(true);
      const t1 = window.setTimeout(() => scrollToBottom(true), 0);
      const t2 = window.setTimeout(() => scrollToBottom(true), 60);
      return () => {
        window.clearTimeout(t1);
        window.clearTimeout(t2);
      };
    }
  }, [suspended, view, scrollToBottom]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !pinnedToBottomRef.current) return;
    if (scrollFrameRef.current !== null)
      cancelAnimationFrame(scrollFrameRef.current);
    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      el.scrollTop = el.scrollHeight;
    });
    return () => {
      if (scrollFrameRef.current !== null) {
        cancelAnimationFrame(scrollFrameRef.current);
        scrollFrameRef.current = null;
      }
    };
  }, [lastLen, lastContent, lastSegCount, lastToolCount, visibleMessageCount]);

  useEffect(() => {
    const scroll = scrollRef.current;
    const messages = messagesRef.current;
    if (!scroll || !messages || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (!pinnedToBottomRef.current || contentResizeFrameRef.current !== null)
        return;
      contentResizeFrameRef.current = window.requestAnimationFrame(() => {
        contentResizeFrameRef.current = null;
        if (pinnedToBottomRef.current) scroll.scrollTop = scroll.scrollHeight;
      });
    });
    observer.observe(messages);
    return () => {
      observer.disconnect();
      if (contentResizeFrameRef.current !== null) {
        window.cancelAnimationFrame(contentResizeFrameRef.current);
        contentResizeFrameRef.current = null;
      }
    };
  }, [activeConversationId, showHero, suspended]);

  if (suspended) {
    return <div className="chat chat--suspended" aria-hidden="true" />;
  }

  if (showHero) {
    return (
      <section
        className={`chat chat--empty${centerEmpty ? " chat--empty-center" : ""}${hideTabs ? " chat--agent" : ""}`}
      >
        {!hideTabs && <SessionTabs />}
        {hideTabs && (
          <div className="chat__greeting">
            <Greeting/></div>
        )}
        <div className="chat__composer-wrap chat__composer-wrap--empty">
          <NewSession
            onSend={sendMessage}
            showHeader={false}
            menusDown
            agentWindow={hideTabs}
            streaming={streaming}
            onStop={stopMessage}
          />
        </div>
        {mcpOpen && <McpModal onClose={() => setMcpOpen(false)} />}
      </section>
    );
  }

  return (
    <section className={`chat${hideTabs ? " chat--agent" : ""}`}>
      {!hideTabs && <SessionTabs />}
      <div
        className="chat__scroll"
        ref={scrollRef}
        onScroll={(event) => {
          const el = event.currentTarget;
          const isBottom =
            el.scrollHeight - el.scrollTop - el.clientHeight < 96;
          pinnedToBottomRef.current = isBottom;

          
          if (
            hiddenMessageCount > 0 &&
            el.scrollTop < 60 &&
            el.scrollHeight > el.clientHeight + 80 &&
            !loadingOlderRef.current
          ) {
            loadingOlderRef.current = true;
            setLoadingOlder(true);
            const prevHeight = el.scrollHeight;
            const prevTop = el.scrollTop;

            setMessageWindow((prev) => ({
              conversationId: activeConversationId,
              count:
                (prev.conversationId === activeConversationId
                  ? prev.count
                  : INITIAL_VISIBLE_MESSAGES) + MESSAGE_PAGE_SIZE,
            }));

            requestAnimationFrame(() => {
              if (scrollRef.current) {
                const diff = scrollRef.current.scrollHeight - prevHeight;
                scrollRef.current.scrollTop = prevTop + diff;
              }
              setTimeout(() => {
                loadingOlderRef.current = false;
                setLoadingOlder(false);
              }, 300);
            });
          }
        }}
      >
        <div className="chat__messages" ref={messagesRef}>
          {loadingOlder && (
            <div className="chat__older-spinner">
              <div className="chat__spinner-icon" />
              <span>Загрузка сообщений...</span>
            </div>
          )}
          {!loadingOlder && hiddenMessageCount > 0 && (
            <button
              type="button"
              className="chat__load-older"
              onClick={() => {
                if (loadingOlderRef.current) return;
                loadingOlderRef.current = true;
                setLoadingOlder(true);
                const prevHeight = scrollRef.current?.scrollHeight ?? 0;
                const prevTop = scrollRef.current?.scrollTop ?? 0;

                setMessageWindow((prev) => ({
                  conversationId: activeConversationId,
                  count:
                    (prev.conversationId === activeConversationId
                      ? prev.count
                      : INITIAL_VISIBLE_MESSAGES) + MESSAGE_PAGE_SIZE,
                }));
                requestAnimationFrame(() => {
                  if (scrollRef.current) {
                    const diff = scrollRef.current.scrollHeight - prevHeight;
                    scrollRef.current.scrollTop = prevTop + diff;
                  }
                  setTimeout(() => {
                    loadingOlderRef.current = false;
                    setLoadingOlder(false);
                  }, 300);
                });
              }}
            >
              Показать предыдущие сообщения ({hiddenMessageCount})
            </button>
          )}
          {visibleMessages.map((m) => (
            <MessageItem key={m.id} message={m}
              editing={editing===m.id} onEdit={setEditing} busy={streaming}
              onSubmit={editing===m.id ? text=>{
                sendMessage(text,m.attachments,undefined,false,true,m.id);
                setEditing(null);
              }:undefined}
            />
          ))}
        </div>
      </div>
      <div className="chat__composer-wrap" style={editIndex>=0?{display:"none"}:undefined}>
        <NewSession
          onSend={sendMessage}
          showHeader={false}
          agentWindow={hideTabs}
          streaming={streaming}
          onStop={stopMessage}
        />
      </div>
      {mcpOpen && <McpModal onClose={() => setMcpOpen(false)} />}
    </section>
  );
}

export const ChatPanel = memo(ChatPanelBase);
