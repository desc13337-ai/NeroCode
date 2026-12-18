import {PanelRight} from "../icons/lucide"
import { memo, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Search } from "../icons/lucide";
import { GoogleIcon } from "../icons/GoogleIcon";
import { useApp } from "../../state/AppContext";
import { useT } from "../../i18n";
import type { TKey } from "../../i18n/translations";
import { fileService } from "../../services/fileService";
import { newRepository } from "../../state";
import { GithubAvatar } from "./GithubAvatar";
import { ProjectSwitcher } from "./ProjectSwitcher";
import { asset } from "../../lib/asset";
import { emit as emitAppEvent } from "../../lib/appEvents";
import "./TitleBar.css";

interface MenuItem {
  key: TKey;
  shortcut?: string;
  onClick: () => void;
  separatorBefore?: boolean;
}

type IdeLayoutIconName = "left" | "bottom" | "right";

function IdeLayoutIcon({ name }: { name: IdeLayoutIconName }): JSX.Element {
  return (
    <span
      className={`titlebar__layout-icon titlebar__layout-icon--${name}`}
      aria-hidden="true"
    />
  );
}

function AgentSidebarIcon(): JSX.Element {
  return <span className="titlebar__agent-sidebar-icon" aria-hidden="true" />;
}

export function WinMinimizeIcon(): JSX.Element {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 10 10"
      fill="none"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <path d="M 0 5 H 10" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

export function WinMaximizeIcon(): JSX.Element {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 10 10"
      fill="none"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <rect
        x="0.5"
        y="0.5"
        width="9"
        height="9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
      />
    </svg>
  );
}

export function WinRestoreIcon(): JSX.Element {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 10 10"
      fill="none"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <path
        d="M 2.5 2.5 V 0.5 H 9.5 V 7.5 H 7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
      />
      <rect
        x="0.5"
        y="2.5"
        width="7"
        height="7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
      />
    </svg>
  );
}

export function WinCloseIcon(): JSX.Element {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 10 10"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M 1 1 L 9 9 M 9 1 L 1 9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinecap="square"
      />
    </svg>
  );
}

function TitleBarBase({
  onToggleSidebar,
  onToggleRight,
  onToggleTerminal,
  onToggleBrowser,
  agentWindow = false,
  leftOpen = false,
  rightOpen = false,
  terminalOpen = false,
  browserOpen = false,
  sidebarPosition = "left",
  onOpenPalette,
  onGoBack,
  onGoForward,
  canGoBack = false,
  canGoForward = false,
}: {
  onToggleSidebar?: () => void;
  onToggleRight?: () => void;
  onToggleTerminal?: () => void;
  onToggleBrowser?: () => void;
  agentWindow?: boolean;
  leftOpen?: boolean;
  rightOpen?: boolean;
  terminalOpen?: boolean;
  browserOpen?: boolean;
  sidebarPosition?: "left" | "right";
  onOpenPalette?: () => void;
  onGoBack?: () => void;
  onGoForward?: () => void;
  canGoBack?: boolean;
  canGoForward?: boolean;
}): JSX.Element {
  const [maximized, setMaximized] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const menuBarRef = useRef<HTMLDivElement>(null);
  const { createConversation, openProjectFromFolder, setView, state } =
    useApp();
  const t = useT();
  const isMac = window.api.window.platform === "darwin";
  const isWindows = window.api.window.platform === "win32";
  const agentOpen = false;

  useEffect(() => {
    window.api.window.isMaximized().then(setMaximized);
    const off = window.api.window.onMaximizedChange(setMaximized);
    return () => off();
  }, []);

  useEffect(() => {
    return window.api.app.onMenuAction((action) => {
      switch (action) {
        case "new-session":
          createConversation(state.activeRepositoryId);
          break;
        case "open-folder":
          void openFolder();
          break;
        case "save":
        case "save-all":
          emitAppEvent("editor:saveAll", undefined);
          break;
        case "settings":
          setView("settings");
          break;
        case "toggle-sidebar":
          onToggleSidebar?.();
          break;
        case "toggle-chat":
          onToggleRight?.();
          break;
        case "toggle-terminal":
          onToggleTerminal?.();
          break;
        case "toggle-browser":
          onToggleBrowser?.();
          break;
        case "quick-palette":
          emitAppEvent("palette:open", undefined);
          break;
        case "search-workspace":
          emitAppEvent("search:open", {});
          break;
        case "zoom-in":
          void window.api.window.zoom(1);
          break;
        case "zoom-out":
          void window.api.window.zoom(-1);
          break;
        case "zoom-reset":
          void window.api.window.zoom(0);
          break;
        case "about":
          void window.api.app.showAbout();
          break;
      }
    });
  }, [
    createConversation,
    state.activeRepositoryId,
    setView,
    onToggleSidebar,
    onToggleRight,
    onToggleTerminal,
    onToggleBrowser,
  ]);

  useEffect(() => {
    if (!openMenu) return;
    function onDown(e: MouseEvent): void {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target as Node))
        setOpenMenu(null);
    }
    function onKey(e: globalThis.KeyboardEvent): void {
      if (e.key === "Escape") setOpenMenu(null);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  async function openFolder(): Promise<void> {
    const picked = await fileService.openFolder();
    if (picked) openProjectFromFolder(newRepository(picked.name, picked.path));
  }

  const menus: { id: string; label: TKey; items: MenuItem[] }[] = [
    {
      id: "file",
      label: "menu.file",
      items: [
        {
          key: "menu.newAgent",
          shortcut: "Ctrl+N",
          onClick: () => createConversation(state.activeRepositoryId),
        },
        {
          key: "menu.openFolder",
          shortcut: "Ctrl+K Ctrl+O",
          onClick: () => void openFolder(),
        },
        {
          key: "menu.newTerminal",
          shortcut: "Ctrl+`",
          onClick: () => onToggleTerminal?.(),
        },
        {
          key: "menu.settings",
          shortcut: "Ctrl+,",
          onClick: () => setView("settings"),
          separatorBefore: true,
        },
        {
          key: "menu.exit",
          onClick: () => window.api.window.close(),
          separatorBefore: true,
        },
      ],
    },
    {
      id: "edit",
      label: "menu.edit",
      items: [
        {
          key: "menu.undo",
          shortcut: "Ctrl+Z",
          onClick: () => document.execCommand("undo"),
        },
        {
          key: "menu.redo",
          shortcut: "Ctrl+Y",
          onClick: () => document.execCommand("redo"),
        },
        {
          key: "menu.cut",
          shortcut: "Ctrl+X",
          onClick: () => document.execCommand("cut"),
          separatorBefore: true,
        },
        {
          key: "menu.copy",
          shortcut: "Ctrl+C",
          onClick: () => document.execCommand("copy"),
        },
        {
          key: "menu.paste",
          shortcut: "Ctrl+V",
          onClick: () => document.execCommand("paste"),
        },
        {
          key: "menu.selectAll",
          shortcut: "Ctrl+A",
          onClick: () => document.execCommand("selectAll"),
          separatorBefore: true,
        },
      ],
    },
    {
      id: "view",
      label: "menu.view",
      items: [
        {
          key: "menu.toggleLeft",
          shortcut: "Ctrl+B",
          onClick: () => onToggleSidebar?.(),
        },
        {
          key: "menu.toggleRight",
          shortcut: "Ctrl+J",
          onClick: () => onToggleRight?.(),
        },
        {
          key: "menu.toggleTerminal",
          shortcut: "Ctrl+`",
          onClick: () => onToggleTerminal?.(),
        },
        {
          key: "menu.zoomIn",
          shortcut: "Ctrl+=",
          onClick: () => void window.api.window.zoom(1),
          separatorBefore: true,
        },
        {
          key: "menu.zoomOut",
          shortcut: "Ctrl+-",
          onClick: () => void window.api.window.zoom(-1),
        },
        {
          key: "menu.zoomReset",
          shortcut: "Ctrl+0",
          onClick: () => void window.api.window.zoom(0),
        },
      ],
    },
    {
      id: "help",
      label: "menu.help",
      items: [
        { key: "menu.about", onClick: () => void window.api.app.showAbout() },
      ],
    },
  ];

  function runItem(item: MenuItem): void {
    setOpenMenu(null);
    item.onClick();
  }

  return (
    <header
      className={`titlebar${isMac ? " titlebar--mac" : ""}${isWindows ? " titlebar--windows" : ""}`}
    >
      <div className="titlebar__menubar" ref={menuBarRef}>
        {agentWindow && (
          <div className="titlebar__nav">
            <button
              type="button"
              className={`titlebar__icon-btn titlebar__agent-sidebar-btn${leftOpen ? "" : " titlebar__agent-sidebar-btn--closed"}`}
              aria-label={leftOpen ? "Close sidebar" : "Open sidebar"}
              aria-expanded={leftOpen}
              data-tip={leftOpen ? "Close sidebar" : "Open sidebar"}
              onClick={onToggleSidebar}
            >
              <AgentSidebarIcon />
            </button>
            <button
              type="button"
              className="titlebar__icon-btn"
              aria-label="Search"
              data-tip="Search"
              onClick={onOpenPalette}
            >
              <Search size={18} strokeWidth={1.1} />
            </button>
            <button
              type="button"
              className="titlebar__icon-btn"
              aria-label="Back"
              disabled={!canGoBack}
              data-tip="Back"
              onClick={onGoBack}
            >
              <ArrowLeft size={18} strokeWidth={1.1} />
            </button>
            <button
              type="button"
              className="titlebar__icon-btn"
              aria-label="Forward"
              disabled={!canGoForward}
              data-tip="Forward"
              onClick={onGoForward}
            >
              <ArrowRight size={18} strokeWidth={1.1} />
            </button>
          </div>
        )}
        {!agentWindow && !isMac && (
          <img
            src={asset("sreda.png")}
            alt="CrabCode"
            className="titlebar__logo"
          />
        )}
        {!agentWindow &&
          !isMac &&
          menus.map((m) => (
            <div key={m.id} className="titlebar__menu">
              <button
                type="button"
                className={`titlebar__menu-btn${openMenu === m.id ? " titlebar__menu-btn--on" : ""}`}
                onClick={() =>
                  setOpenMenu((cur) => (cur === m.id ? null : m.id))
                }
                onMouseEnter={() => setOpenMenu((cur) => (cur ? m.id : cur))}
              >
                {t(m.label)}
              </button>
              {openMenu === m.id && (
                <div className="titlebar__dropdown" role="menu">
                  {m.items.map((item) => (
                    <div key={item.key}>
                      {item.separatorBefore && (
                        <div className="titlebar__dropdown-sep" />
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        className="titlebar__dropdown-item"
                        onClick={() => runItem(item)}
                      >
                        <span className="titlebar__dropdown-label">
                          {t(item.key)}
                        </span>
                        {item.shortcut && (
                          <span className="titlebar__dropdown-shortcut">
                            {isMac
                              ? item.shortcut.replace(/Ctrl/g, "⌘")
                              : item.shortcut}
                          </span>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        {!agentWindow && <ProjectSwitcher />}
      </div>

      <div className="titlebar__drag" />

      <div className="titlebar__controls">
        {!agentWindow && (
          <>
            <button
              className="titlebar__icon-btn titlebar__agent-btn"
              type="button"
              aria-label="Open Agent"
              data-tip="Open Agent"
              onClick={() => void window.api.app.openAgentWindow()}
            >
              <span className="titlebar__agent-label">Agent</span>
              <ArrowUpRight
                className="titlebar__agent-arrow"
                size={16}
                strokeWidth={2.2}
              />
            </button>
            <GithubAvatar />
          </>
        )}
        {!agentWindow && (
          <button
            className={`titlebar__icon-btn titlebar__layout-btn${leftOpen ? " titlebar__icon-btn--on" : ""}`}
            type="button"
            aria-label={t("nav.toggleFiles")}
            aria-pressed={leftOpen}
            data-tip={t("nav.toggleFilesHint")}
            onClick={onToggleSidebar}
          >
            <IdeLayoutIcon
              name={sidebarPosition === "left" ? "left" : "right"}
            />
          </button>
        )}
        {!agentWindow && (
          <>
            <button
              className={`titlebar__icon-btn titlebar__layout-btn${terminalOpen ? " titlebar__icon-btn--on" : ""}`}
              type="button"
              aria-label={t("nav.openTerminal")}
              aria-pressed={terminalOpen}
              data-tip={t("nav.openTerminalHint")}
              onClick={onToggleTerminal}
            >
              <IdeLayoutIcon name="bottom" />
            </button>
            <button
              className={`titlebar__icon-btn titlebar__layout-btn${rightOpen ? " titlebar__icon-btn--on" : ""}`}
              type="button"
              aria-label={t("nav.toggleChat")}
              aria-pressed={rightOpen}
              data-tip={t("nav.toggleChatHint")}
              onClick={onToggleRight}
            >
              <IdeLayoutIcon
                name={sidebarPosition === "left" ? "right" : "left"}
              />
            </button>
          </>
        )}

        {agentWindow && (
          <>
            <button
              className={`titlebar__icon-btn titlebar__browser-btn titlebar__agent-browser-btn${browserOpen ? " titlebar__icon-btn--on" : ""}`}
              type="button"
              aria-label="Workspace panels"
              aria-pressed={browserOpen}
              data-tip="Workspace panels"
              onClick={onToggleBrowser}
            >
              <PanelRight size={19} strokeWidth={1.5} />
            </button>
            <button
              className="titlebar__agent-btn"
              type="button"
              aria-label="Open IDE"
              onClick={() =>
                void window.api.app.returnToIde({
                  conversations: state.conversations,
                  repositoryConversationIds: Object.fromEntries(
                    state.repositories.map((repository) => [
                      repository.id,
                      repository.conversationIds,
                    ]),
                  ),
                  activeConversationId: state.activeConversationId,
                })
              }
            >
              <span className="titlebar__agent-label">IDE</span>
              <ArrowUpRight
                className="titlebar__agent-arrow"
                size={16}
                strokeWidth={2.2}
              />
            </button>
          </>
        )}

        {!isMac && <div className="titlebar__controls-sep" />}

        {!isMac && (
          <>
            <button
              className="titlebar__control"
              type="button"
              aria-label={t("nav.minimize")}
              onClick={() => window.api.window.minimize()}
            >
              <WinMinimizeIcon />
            </button>
            <button
              className="titlebar__control"
              type="button"
              aria-label={maximized ? t("nav.restore") : t("nav.maximize")}
              onClick={() =>
                window.api.window.toggleMaximize().then(setMaximized)
              }
            >
              {maximized ? <WinRestoreIcon /> : <WinMaximizeIcon />}
            </button>
            <button
              className="titlebar__control titlebar__control--danger"
              type="button"
              aria-label={t("nav.close")}
              onClick={() => window.api.window.close()}
            >
              <WinCloseIcon />
            </button>
          </>
        )}
      </div>
    </header>
  );
}

export const TitleBar = memo(TitleBarBase);
