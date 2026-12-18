import { memo, useEffect, useRef, useState } from "react";
import { Plus, History, Check, Hash, AtSign } from "../icons/lucide";
import { useApp, useActiveConversation } from "../../state/AppContext";
import { useT } from "../../i18n";
import { emit } from "../../lib/appEvents";
import { ContextUsageControl } from "./ContextUsageControl";
import { GoogleIcon } from "../icons/GoogleIcon";
import "./SessionTabs.css";

function SessionTabsBase(): JSX.Element {
  const { state, createConversation, selectConversation } = useApp();
  const activeConversation = useActiveConversation();
  const t = useT();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDown(e: MouseEvent): void {
      const target = e.target as Node;
      if (menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
    }
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape") {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [state.activeConversationId]);

  const activeRepo =
    state.repositories.find((r) => r.id === state.activeRepositoryId) ?? null;
  const sessions = (activeRepo?.conversationIds ?? [])
    .map((id) => state.conversations[id])
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const activeTitle = activeConversation?.title ?? t("sessions.title");

  return (
    <div className="stabs">
      <div className="stabs__left">
        <ContextUsageControl
          closeWhen={menuOpen}
          onOpen={() => setMenuOpen(false)}
        />

        <button
          className="stabs__action stabs__browser-action"
          type="button"
          aria-label="Open Google in internal browser"
          data-tip="Google — internal browser"
          onClick={() =>
            emit("browser:toggle", {
              on: true,
              url: "https://www.google.com",
            })
          }
        >
          <GoogleIcon size={14} />
        </button>
        <button
          className="stabs__action"
          type="button"
          aria-label={t("chat.mentionFile")}
          data-tip={t("chat.mentionFile")}
          onClick={() => emit("composer:insert", { text: "#" })}
        >
          <Hash size={14} />
        </button>
        <button
          className="stabs__action"
          type="button"
          aria-label="Mention"
          data-tip="Mention"
          onClick={() => emit("composer:insert", { text: "@" })}
        >
          <AtSign size={14} />
        </button>
      </div>

      <div className="stabs__actions">
        <button
          className="stabs__action"
          type="button"
          aria-label={t("sessions.new")}
          data-tip={t("sessions.new")}
          onClick={() => createConversation(state.activeRepositoryId)}
        >
          <Plus size={14} />
        </button>
        <div className="stabs__history-wrap" ref={menuRef}>
          <button
            className="stabs__sessions-btn"
            type="button"
            aria-label={t("sessions.title")}
            data-tip={activeTitle}
            aria-expanded={menuOpen}
            onClick={() => {
              setMenuOpen((value) => !value);
            }}
          >
            <History size={14} />
            <span className="stabs__sessions-label">{activeTitle}</span>
          </button>
          {menuOpen && (
            <div className="stabs__menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="stabs__menu-item"
                onClick={() => {
                  createConversation(state.activeRepositoryId);
                  setMenuOpen(false);
                }}
              >
                <Plus size={13} />
                <span className="stabs__menu-label">{t("sessions.new")}</span>
              </button>
              <div className="stabs__menu-sep" />
              {sessions.length === 0 ? (
                <div className="stabs__menu-empty">
                  {t("sessions.emptyNoSessions")}
                </div>
              ) : (
                sessions.map((conv) => (
                  <button
                    key={conv.id}
                    type="button"
                    role="menuitem"
                    className="stabs__menu-item"
                    onClick={() => {
                      selectConversation(conv.id);
                      setMenuOpen(false);
                    }}
                  >
                    <span className="stabs__menu-label">{conv.title}</span>
                    {conv.id === state.activeConversationId && (
                      <Check size={13} />
                    )}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export const SessionTabs = memo(SessionTabsBase);
