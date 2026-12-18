import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  FolderOpen,
  MessageCircle,
  Pin,
  Plus,
  Puzzle,
  Settings,
  Check,
  SlidersHorizontal,
  Terminal,
} from "../icons/lucide";
import { useApp } from "../../state/AppContext";
import { useT } from "../../i18n";
import type { Conversation } from "../../domain/types";
import { emit as emitAppEvent } from "../../lib/appEvents";
import { ContextMenu, type MenuItem } from "../sidebar/ContextMenu";
import { SessionChatIcon } from "../icons/WorkspaceIcons";
import { PluginIcon } from "../icons/PluginIcon";
import "./SessionsPanel.css";

interface MenuState {
  x: number;
  y: number;
  id: string;
}

type HomeSection = "recents" | "projects" | "artifacts";
type SessionSort = "recent" | "name" | "pinned";

type HomeIconProps = {
  size?: number;
  strokeWidth?: number;
  className?: string;
};
function NewChatIcon(props: HomeIconProps): JSX.Element {
  return <Plus {...props} />;
}
function SessionSortIcon(props: HomeIconProps): JSX.Element {
  return <SlidersHorizontal {...props} />;
}
function TerminalIcon(props: HomeIconProps): JSX.Element {
  return <Terminal {...props} />;
}

function SessionsPanelBase({
  onProjects,
}: {
  onProjects?: () => void;
} = {}): JSX.Element {
  const {
    state,
    runningConversationIds,
    createConversation,
    selectConversation,
    deleteConversation,
    renameConversation,
    togglePinConversation,
    openProject,
    selectProject,
    setView,
  } = useApp();
  const t = useT();
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [section, setSection] = useState<HomeSection>("recents");
  const [sessionSort, setSessionSort] = useState<SessionSort>("recent");
  const [sortOpen, setSortOpen] = useState(false);
  const sortRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sortOpen) return;
    const onPointerDown = (event: MouseEvent): void => {
      if (!sortRef.current?.contains(event.target as Node)) setSortOpen(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") setSortOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [sortOpen]);

  const recents = useMemo(() => {
    const conversations = Object.values(state.conversations).filter(
      (conversation) => conversation.repositoryId === state.activeRepositoryId,
    );
    return conversations.sort((a, b) => {
      if (sessionSort === "name") return a.title.localeCompare(b.title);
      if (sessionSort === "pinned" && a.pinned !== b.pinned)
        return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
  }, [state.conversations, state.activeRepositoryId, sessionSort]);

  const artifacts = useMemo(() => {
    const activeRepository = state.repositories.find(
      (repository) => repository.id === state.activeRepositoryId,
    );
    if (!activeRepository) return [];
    return (state.changes[activeRepository.id] ?? [])
      .map((change) => ({
        ...change,
        repositoryId: activeRepository.id,
        repositoryName: activeRepository.name,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [state.changes, state.activeRepositoryId, state.repositories]);

  const menuItems: MenuItem[] = useMemo(() => {
    if (!menu) return [];
    const chat = state.conversations[menu.id];
    if (!chat) return [];
    return [
      {
        label: chat.pinned ? t("sessions.unpin") : t("sessions.pin"),
        onClick: () => togglePinConversation(chat.id),
      },
      {
        label: t("sessions.rename"),
        shortcut: "F2",
        onClick: () => setRenamingId(chat.id),
      },
      { separator: true },
      {
        label: t("sessions.delete"),
        danger: true,
        onClick: () => deleteConversation(chat.id),
      },
    ];
  }, [menu, state.conversations, togglePinConversation, deleteConversation, t]);

  const openCode = (): void => {
    void window.api.app.returnToIde({
      conversations: state.conversations,
      repositoryConversationIds: Object.fromEntries(
        state.repositories.map((repository) => [
          repository.id,
          repository.conversationIds,
        ]),
      ),
      activeConversationId: state.activeConversationId,
    });
  };

  const selectRecent = (conversation: Conversation): void => {
    if (
      conversation.repositoryId &&
      conversation.repositoryId !== state.activeRepositoryId
    ) {
      selectProject(conversation.repositoryId);
    }
    selectConversation(conversation.id);
  };

  const createNewChat = (): void => {
    createConversation(state.activeRepositoryId);
    setSection("recents");
  };

  return (
    <aside className="sessions sessions--home">
      <nav className="sessions__home-nav" aria-label="Home actions">
        <button
          type="button"
          className="sessions__home-action"
          onClick={createNewChat}
        >
          <span className="sessions__home-action-icon">
            <NewChatIcon size={19} strokeWidth={0.95} />
          </span>
          <span className="sessions__home-action-label">New chat</span>
        </button>
        <button
          type="button"
          className="sessions__home-action"
          onClick={() => {
            emitAppEvent("plugins:open", undefined);
          }}
        >
          <span className="sessions__home-action-icon">
            <PluginIcon size={18} strokeWidth={0.85} />
          </span>
          <span className="sessions__home-action-label">Plugins</span>
        </button>
        <button
          type="button"
          className="sessions__home-action"
          onClick={() => {
            onProjects?.();
          }}
        >
          <span className="sessions__home-action-icon">
            <FolderOpen size={17} strokeWidth={1.6} />
          </span>
          <span className="sessions__home-action-label">Projects</span>
        </button>
        <button
          type="button"
          className="sessions__home-action"
          onClick={() => setView("settings")}
        >
          <span className="sessions__home-action-icon">
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              <rect x="2" y="2" width="20" height="20" rx="6" />
              <path d="M5 8h3m4 0h7M5 16h7m4 0h3" />
              <circle cx="10" cy="8" r="2" />
              <circle cx="14" cy="16" r="2" />
            </svg>
          </span>
          <span className="sessions__home-action-label">Settings</span>
        </button>
      </nav>

      <div className="sessions__section-head">
        <span className="sessions__section-title">
          {section === "recents"
            ? "Projects"
            : section === "projects"
              ? "Plugins"
              : "Terminal"}
        </span>
        {section === "recents" && (
          <button
            className="addFolder"
            title="Open project"
            onClick={() => void openProject()}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
              stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 13.5H3A1.5 1.5 0 0 1 1.5 12V3.5A1.5 1.5 0 0 1 3 2h3l2 2h4.5A1.5 1.5 0 0 1 14 5.5V7"/>
              <path d="M9.5 11.5h6m-3-3v6"/>
            </svg>
          </button>
        )}
        {section === "recents" && (
          <div className="sessions__sort-wrap" ref={sortRef}>
            <button
              type="button"
              className={`sessions__filter${sortOpen ? " sessions__filter--active" : ""}`}
              aria-label="Sort sessions"
              aria-expanded={sortOpen}
              data-tip="Sort sessions"
              onClick={() => setSortOpen((value) => !value)}
            >
              <SessionSortIcon size={19} strokeWidth={0.8} />
            </button>
            {sortOpen && (
              <div className="sessions__sort-menu" role="menu">
                {(
                  [
                    ["recent", "Recent activity"],
                    ["pinned", "Pinned first"],
                    ["name", "Name"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={sessionSort === value}
                    className={`sessions__sort-item${sessionSort === value ? " sessions__sort-item--active" : ""}`}
                    onClick={() => {
                      setSessionSort(value);
                      setSortOpen(false);
                    }}
                  >
                    <span>{label}</span>
                    {sessionSort === value && (
                      <Check size={13} strokeWidth={1} />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {section === "projects" && (
          <button
            type="button"
            className="sessions__filter"
            aria-label="Open project"
            data-tip="Open project"
            onClick={() => void openProject()}
          >
            <Plus size={14} strokeWidth={0.7} />
          </button>
        )}
      </div>

      <div className="sessions__body">
        {section === "recents" && (
          <>
            {[...state.repositories, { id: null, name: "No project" }].map(
              (repo) => {
                const rows = recents.filter(
                  (c) => (c.repositoryId ?? null) === repo.id,
                );
                if (!repo.id && !rows.length) return null;
                return (
                  <div key={repo.id ?? "none"} className="repo">
                    <button
                      onClick={() => {
                        if (repo.id) selectProject(repo.id);
                        createConversation(repo.id);
                      }}
                    >
                      <FolderOpen size={16} strokeWidth={1.5} />
                      {repo.name}
                    </button>
                    {rows.map((conversation) => (
                      <SessionRow
                        key={conversation.id}
                        conv={conversation}
                        active={conversation.id === state.activeConversationId}
                        renaming={renamingId === conversation.id}
                        working={runningConversationIds.includes(
                          conversation.id,
                        )}
                        onSelect={() => selectRecent(conversation)}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          setMenu({
                            x: event.clientX,
                            y: event.clientY,
                            id: conversation.id,
                          });
                        }}
                        onRename={(title) => {
                          const nextTitle = title.trim();
                          if (nextTitle)
                            renameConversation(conversation.id, nextTitle);
                          setRenamingId(null);
                        }}
                        onCancelRename={() => setRenamingId(null)}
                      />
                    ))}
                  </div>
                );
              },
            )}
          </>
        )}

        {section === "projects" && (
          <>
            {state.repositories.map((repository) => (
              <button
                type="button"
                key={repository.id}
                className={`session session--project${repository.id === state.activeRepositoryId ? " session--active" : ""}`}
                onClick={() => {
                  selectProject(repository.id);
                  setSection("recents");
                }}
              >
                <Puzzle size={15} strokeWidth={0.7} className="session__icon" />
                <span className="session__title">{repository.name}</span>
                <span className="session__meta">
                  {repository.conversationIds.length}
                </span>
              </button>
            ))}
            {state.repositories.length === 0 && (
              <EmptyState
                icon={<Puzzle size={18} strokeWidth={0.7} />}
                label="No plugins"
                action="Open project"
                onAction={() => void openProject()}
              />
            )}
          </>
        )}

        {section === "artifacts" && (
          <>
            {artifacts.map((artifact) => (
              <button
                type="button"
                key={`${artifact.repositoryId}:${artifact.path}`}
                className="session session--artifact"
                onClick={openCode}
              >
                <TerminalIcon
                  size={14}
                  strokeWidth={1.2}
                  className="session__icon"
                />
                <span className="session__title">{artifact.path}</span>
                <span className="session__meta">{artifact.repositoryName}</span>
              </button>
            ))}
            {artifacts.length === 0 && (
              <EmptyState
                icon={<TerminalIcon size={18} strokeWidth={1.2} />}
                label="No terminal activity"
              />
            )}
          </>
        )}
      </div>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems}
          variant="plain"
          className="ctx-menu--narrow session-context-menu"
          onClose={() => setMenu(null)}
        />
      )}
    </aside>
  );
}

export const SessionsPanel = memo(SessionsPanelBase);

function EmptyState({
  icon,
  label,
  action,
  onAction,
}: {
  icon: React.ReactNode;
  label: string;
  action?: string;
  onAction?: () => void;
}): JSX.Element {
  return (
    <div className="sessions__empty-state">
      <span className="sessions__empty-icon">{icon}</span>
      <span>{label}</span>
      {action && onAction && (
        <button type="button" onClick={onAction}>
          {action}
        </button>
      )}
    </div>
  );
}

const SessionRow = memo(
  function SessionRow({
    conv,
    active,
    renaming,
    working,
    onSelect,
    onContextMenu,
    onRename,
    onCancelRename,
  }: {
    conv: Conversation;
    active: boolean;
    renaming: boolean;
    working: boolean;
    onSelect: () => void;
    onContextMenu: (event: React.MouseEvent) => void;
    onRename: (title: string) => void;
    onCancelRename: () => void;
  }): JSX.Element {
    // `working` is provided by AppContext: the sidebar only receives
    // conversation metadata, so message.streaming is never set here.
    const streaming =
      working || conv.messages.some((message) => message.streaming);

    if (renaming) {
      return (
        <div className="session session--renaming">
          <input
            className="session__rename"
            defaultValue={conv.title}
            autoFocus
            onFocus={(event) => event.target.select()}
            onBlur={(event) => onRename(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                onRename((event.target as HTMLInputElement).value);
              }
              if (event.key === "Escape") onCancelRename();
            }}
          />
        </div>
      );
    }

    return (
      <div
        role="button"
        tabIndex={0}
        className={`session${active ? " session--active" : ""}`}
        onClick={onSelect}
        onContextMenu={onContextMenu}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onSelect();
          }
        }}
      >
        {streaming ? (
          <span className="session__thinking" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
        ) : (
          <MessageCircle size={14} strokeWidth={1} className="session__icon" />
        )}
        <span className="session__title">{conv.title}</span>
        {conv.pinned && (
          <Pin size={11} strokeWidth={0.7} className="session__pin" />
        )}
      </div>
    );
  },
  (previous, next) =>
    previous.conv === next.conv &&
    previous.active === next.active &&
    previous.renaming === next.renaming &&
    previous.working === next.working,
);
