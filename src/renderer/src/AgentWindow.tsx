import { FilesPanel } from "./components/files/FilesPanel";
import { CodeEditor } from "./components/editor/CodeEditor";
import { Projects, Cowork } from "./Profile";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePersistentState } from "./lib/uiPersist";
import { AppProvider, useApp } from "./state/AppContext";
import { PluginProvider } from "./state/PluginContext";
import { I18nProvider } from "./i18n";
import { TitleBar } from "./components/titlebar/TitleBar";
import { SessionsPanel } from "./components/sessions/SessionsPanel";
import { ChatPanel } from "./components/chat/ChatPanel";
import { BrowserPanel } from "./components/browser/BrowserPanel";
import { SettingsView } from "./components/settings/SettingsView";
import { TerminalPanel } from "./components/terminal/TerminalPanel";
import { GlobalPalette } from "./components/palette/GlobalPalette";
import {
  PluginsMarketModal,
  PluginsModal,
} from "./components/plugins/PluginsModal";
import { TooltipLayer } from "./components/ui/Tooltip";
import { Toaster } from "./components/toast/Toaster";
import { Welcome, hasSeenWelcome } from "./components/welcome/Welcome";
import { on as onAppEvent, emit, queueTerminalCommand } from "./lib/appEvents";
import "./App.css";
import "./Reference.css";
import {
  Terminal,
  FolderOpen,
  Globe,
  X,
} from "./components/icons/lucide";

const LEFT_MIN = 190;
const LEFT_DEFAULT = 308;
const LEFT_MAX = 410;

function AgentWindowContent(): JSX.Element {
  const {
    state,
    setView,
    createConversation,
    openProject,
    goBack,
    goForward,
    canGoBack,
    canGoForward,
  } = useApp();
  const [showWelcome, setShowWelcome] = useState(() => !hasSeenWelcome());
  const [leftOpen, setLeftOpen] = usePersistentState("agent.leftOpen", true);
  const [leftWidth, setLeftWidth] = usePersistentState(
    "agent.leftWidth.claudePixelMatch",
    LEFT_DEFAULT,
  );
  const [resizing, setResizing] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pluginsModalOpen, setPluginsModalOpen] = useState(false);
  const [pluginsMarketOpen, setPluginsMarketOpen] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [terminalMounted, setTerminalMounted] = useState(false);
  const [files, showFiles] = useState(false);
  const [tools, showTools] = useState(false);
  const [board, setBoard] = useState(false);
  const [projects, showProjects] = useState(false);
  const [browserOpen, setBrowserOpen] = useState(false);
  const terminalMountedRef = useRef(false);
  const terminalUnmountTimerRef = useRef<number | null>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const settingsOpen = state.view === "settings";
  const [settingsMounted, setSettingsMounted] = useState(false);
  const setViewRef = useRef(setView);
  setViewRef.current = setView;
  const closeSettings = useCallback(() => setViewRef.current("chat"), []);
  const activeRepositoryPath =
    state.repositories.find(
      (repository) => repository.id === state.activeRepositoryId,
    )?.path ?? null;

  useEffect(() => {
    const syncWelcome = (): void => {
      if (hasSeenWelcome()) setShowWelcome(false);
    };
    window.addEventListener("storage", syncWelcome);
    window.addEventListener("focus", syncWelcome);
    return () => {
      window.removeEventListener("storage", syncWelcome);
      window.removeEventListener("focus", syncWelcome);
    };
  }, []);

  useEffect(() => {
    setLeftWidth((width) => Math.min(LEFT_MAX, Math.max(LEFT_MIN, width)));
  }, []);

  const openTerminal = useCallback((): void => {
    if (terminalUnmountTimerRef.current !== null) {
      window.clearTimeout(terminalUnmountTimerRef.current);
      terminalUnmountTimerRef.current = null;
    }
    terminalMountedRef.current = true;
    setTerminalMounted(true);
    setTerminalOpen(true);
  }, []);

  const toggleTerminal = useCallback((): void => {
    setTerminalOpen((open) => {
      if (!open) {
        if (terminalUnmountTimerRef.current !== null) {
          window.clearTimeout(terminalUnmountTimerRef.current);
          terminalUnmountTimerRef.current = null;
        }
        terminalMountedRef.current = true;
        setTerminalMounted(true);
      }
      return !open;
    });
  }, []);

  const startResizeLeft = useCallback(
    (event: React.PointerEvent<HTMLDivElement>): void => {
      event.preventDefault();
      setResizing(true);
      const main = mainRef.current;
      if (!main) return;
      const left = main.getBoundingClientRect().left;
      const onMove = (moveEvent: PointerEvent): void => {
        const next = Math.min(
          LEFT_MAX,
          Math.max(LEFT_MIN, moveEvent.clientX - left),
        );
        setLeftWidth(next);
      };
      const onUp = (): void => {
        setResizing(false);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [setLeftWidth],
  );

  useEffect(() => {
    if (settingsOpen) setSettingsMounted(true);
  }, [settingsOpen]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setView("chat");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settingsOpen, setView]);

  useEffect(() => {
    let awaitingOpenFolder = false;
    let chordTimer: ReturnType<typeof setTimeout> | null = null;
    const onKey = (event: KeyboardEvent): void => {
      const mod = event.ctrlKey || event.metaKey;
      const code = event.code;
      if (awaitingOpenFolder) {
        awaitingOpenFolder = false;
        if (chordTimer) clearTimeout(chordTimer);
        if (mod && code === "KeyO") {
          event.preventDefault();
          void openProject();
          return;
        }
      }
      if (!mod) return;
      if (code === "KeyP" && event.shiftKey) {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      } else if (code === "KeyK") {
        event.preventDefault();
        awaitingOpenFolder = true;
        chordTimer = setTimeout(() => (awaitingOpenFolder = false), 1200);
      } else if (code === "KeyN") {
        event.preventDefault();
        createConversation(state.activeRepositoryId);
      } else if (code === "KeyB") {
        event.preventDefault();
        setLeftOpen((open) => !open);
      } else if (code === "Backquote") {
        event.preventDefault();
        toggleTerminal();
      } else if (code === "Comma") {
        event.preventDefault();
        setView("settings");
      } else if (code === "Equal" || code === "NumpadAdd") {
        event.preventDefault();
        void window.api.window.zoom(1);
      } else if (code === "Minus" || code === "NumpadSubtract") {
        event.preventDefault();
        void window.api.window.zoom(-1);
      } else if (code === "Digit0" || code === "Numpad0") {
        event.preventDefault();
        void window.api.window.zoom(0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (chordTimer) clearTimeout(chordTimer);
    };
  }, [
    createConversation,
    openProject,
    setLeftOpen,
    setView,
    state.activeRepositoryId,
    toggleTerminal,
  ]);

  useEffect(() => {
    const onWheel = (event: WheelEvent): void => {
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      void window.api.window.zoom(event.deltaY < 0 ? 1 : -1);
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => onAppEvent("palette:open", () => setPaletteOpen(true)), []);
  useEffect(
    () =>
      onAppEvent("plugins:open", () => {
        setPluginsMarketOpen(false);
        setPluginsModalOpen(true);
      }),
    [],
  );

  useEffect(() => {
    return onAppEvent("terminal:run", (payload) => {
      if (terminalUnmountTimerRef.current !== null) {
        window.clearTimeout(terminalUnmountTimerRef.current);
        terminalUnmountTimerRef.current = null;
      }
      if (!terminalMountedRef.current) queueTerminalCommand(payload);
      terminalMountedRef.current = true;
      setTerminalMounted(true);
      setTerminalOpen(true);
    });
  }, []);

  useEffect(() => {
    return onAppEvent("browser:toggle", ({ on, url }) => {
      setBrowserOpen((open) => (on === undefined ? !open : on));
      if (url) {
        window.setTimeout(() => emit("browser:navigate", { url }), 50);
      }
    });
  }, []);

  useEffect(() => {
    return window.api.browser.onCommand((command) => {
      if (command.kind === "navigate" && command.url) {
        setBrowserOpen(true);
        window.setTimeout(
          () => emit("browser:navigate", { url: command.url! }),
          50,
        );
      } else if (
        command.kind === "capture" &&
        command.requestId &&
        command.captureKind
      ) {
        if (!browserOpen) {
          window.api.browser.captureResult({
            requestId: command.requestId,
            ok: false,
            error: "Browser is not open. Open it first (browser_open).",
          });
          return;
        }
        emit("browser:capture", {
          kind: command.captureKind,
          requestId: command.requestId,
        });
      }
    });
  }, [browserOpen]);

  useEffect(() => {
    return onAppEvent("browser:captured", (payload) => {
      window.api.browser.captureResult(payload);
    });
  }, []);

  return (
    <div
      className={
        "app app--agent " +
        (board
          ? "cowork"
          : projects
            ? "projects"
            : pluginsModalOpen
              ? "plugins"
              : "")
      }
    >
      <TitleBar
        agentWindow
        leftOpen={leftOpen}
        terminalOpen={terminalOpen}
        onToggleSidebar={() => setLeftOpen((value) => !value)}
        onToggleTerminal={toggleTerminal}
        onToggleBrowser={() => showTools(!tools)}
        browserOpen={browserOpen}
        onOpenPalette={() => setPaletteOpen(true)}
        onGoBack={goBack}
        onGoForward={goForward}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
      />
      <div
        ref={mainRef}
        className={`app__main${resizing ? " app__main--resizing" : ""}`}
        style={
          {
            "--left-w": projects || pluginsModalOpen ? `min(238px, ${leftWidth}px)` : `${leftWidth}px`,
          } as React.CSSProperties
        }
      >
        <div className="app__row">
          <div
            className={`app__panel app__panel--left${leftOpen ? "" : " app__panel--collapsed"}`}
          >
            <div className="app__panel-inner app__panel-inner--left">
              <div className="modes">
                <button aria-pressed={!board} onClick={() => setBoard(false)}>
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                    strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m5 4-4 4 4 4m6-8 4 4-4 4"/>
                  </svg> Code
                </button>
                <button
                  aria-pressed={board}
                  onClick={() => {
                    showProjects(false);
                    setPluginsModalOpen(false);
                    setBoard(true);
                  }}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 16 16"
                    fill="none" stroke="currentColor" strokeWidth="1.25"
                    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
                  >
                    <rect x="1.25" y="4.25" width="13.5" height="9.5" rx="2.25" />
                    <path d="M5.5 4V3a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1M1.5 8Q8 11 14.5 8M8 8.5v2" />
                  </svg>{" "}
                  Cowork
                </button>
              </div>
              {board ? (
                <div id="team-nav" />
              ) : (
                <div
                  onClickCapture={() => {
                    setPluginsModalOpen(false);
                    showProjects(false);
                    setBoard(false);
                  }}
                  style={{ display: "contents" }}
                >
                  <SessionsPanel onProjects={() => showProjects(true)} />
                </div>
              )}
            </div>
          </div>

          {leftOpen && (
            <div
              className="app__resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label="Изменить ширину списка сессий"
              onPointerDown={startResizeLeft}
            >
              <span className="app__resizer-line" />
            </div>
          )}

          <div className="app__rightside">
            <div className="app__row app__row--inner">
              <div className="app__agent-center">
                <div
                  className="app__agent-chat"
                  style={{ position: "relative" }}
                >
                  <ChatPanel
                    centerEmpty
                    hideTabs
                    suspended={
                      settingsOpen || projects || board || pluginsModalOpen
                    }
                  />
                  {board && (
                    <Cowork
                      key={state.activeRepositoryId}
                      close={() => setBoard(false)}
                    />
                  )}
                  {projects && <Projects close={() => showProjects(false)} />}
                  {pluginsModalOpen && (
                    <PluginsModal
                      onClose={() => setPluginsModalOpen(false)}
                      onBrowse={() => {
                        setPluginsModalOpen(false);
                        setPluginsMarketOpen(true);
                      }}
                    />
                  )}
                  {tools && (
                    <>
                      <div
                        className="dismiss"
                        onClick={() => showTools(false)}
                      />
                      <div className="tools" onClick={() => showTools(false)}>
                        <button
                          aria-pressed={browserOpen}
                          onClick={() => setBrowserOpen(!browserOpen)}
                        >
                          <Globe size={16} /> Browser
                        </button>
                        <button
                          aria-pressed={files}
                          onClick={() => showFiles(!files)}
                        >
                          <FolderOpen size={16} /> Files
                        </button>
                        <button
                          aria-pressed={terminalOpen}
                          onClick={toggleTerminal}
                        >
                          <Terminal size={16} /> Terminal
                        </button>
                        <button onClick={() => setPaletteOpen(true)}>
                          Search
                        </button>
                        <button
                          onClick={() =>
                            document
                              .querySelector<HTMLButtonElement>(
                                ".titlebar__agent-btn",
                              )
                              ?.click()
                          }
                        >
                          Open IDE ↗
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
              <div className="dock" hidden={!files && !browserOpen}>
                {browserOpen && (
                  <section>
                    <BrowserPanel onClose={() => setBrowserOpen(false)} />
                  </section>
                )}
                <section className="filePane" hidden={!files}>
                  <header>
                    Files
                    <button
                      title="Open IDE"
                      onClick={() =>
                        document
                          .querySelector<HTMLButtonElement>(
                            ".titlebar__agent-btn",
                          )
                          ?.click()
                      }
                    >
                      ⋮
                    </button>
                    <button
                      aria-label="Close files"
                      onClick={() => showFiles(false)}
                    >
                      <X size={16} />
                    </button>
                  </header>
                  <CodeEditor />
                  <div className="tree">
                    <FilesPanel />
                  </div>
                </section>
              </div>
            </div>
            {terminalMounted && (
              <div
                className={`app__terminal${terminalOpen ? " app__terminal--open" : ""}`}
              >
                <TerminalPanel
                  onClose={() => {
                    setTerminalOpen(false);
                    if (terminalUnmountTimerRef.current !== null) {
                      window.clearTimeout(terminalUnmountTimerRef.current);
                    }
                    terminalUnmountTimerRef.current = window.setTimeout(() => {
                      terminalUnmountTimerRef.current = null;
                      terminalMountedRef.current = false;
                      setTerminalMounted(false);
                    }, 220);
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>
      {settingsMounted && (
        <div
          className={`app__settings-overlay${settingsOpen ? " app__settings-overlay--open" : ""}`}
          aria-hidden={!settingsOpen}
          onMouseDown={closeSettings}
        >
          <SettingsView
            onClose={closeSettings}
            activeRepositoryPath={activeRepositoryPath}
            host="agent"
          />
        </div>
      )}
      {paletteOpen && (
        <GlobalPalette
          onClose={() => setPaletteOpen(false)}
          toggleLeft={() => setLeftOpen((open) => !open)}
          toggleRight={() => undefined}
          toggleTerminal={toggleTerminal}
          openPlugins={() => {
            setPluginsMarketOpen(false);
            setPluginsModalOpen(true);
          }}
        />
      )}
      {pluginsMarketOpen && (
        <PluginsMarketModal onClose={() => setPluginsMarketOpen(false)} />
      )}
      <Toaster />
      <TooltipLayer />
      {showWelcome && <Welcome onStart={() => setShowWelcome(false)} />}
    </div>
  );
}

export function AgentWindow(): JSX.Element {
  return (
    <I18nProvider>
      <AppProvider>
        <AgentWindowWithProjectPlugins />
      </AppProvider>
    </I18nProvider>
  );
}

function AgentWindowWithProjectPlugins(): JSX.Element {
  const { state } = useApp();
  const activeRepository = state.repositories.find(
    (repository) => repository.id === state.activeRepositoryId,
  );
  const workspaceRoot =
    activeRepository?.source === "ssh"
      ? undefined
      : (activeRepository?.path ?? undefined);
  return (
    <PluginProvider workspaceRoot={workspaceRoot}>
      <AgentWindowContent />
    </PluginProvider>
  );
}
