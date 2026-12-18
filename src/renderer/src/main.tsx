import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/700.css";
import { App } from "./App";
import { AgentWindow } from "./AgentWindow";
import { PluginProvider } from "./state/PluginContext";
import { EditorWindow } from "./components/editor/EditorWindow";
import { I18nProvider } from "./i18n";
import { initTheme, applyTheme, applyThemeId } from "./lib/theme";
import { installWorkspaceSync } from "./lib/workspaceSync";
import "./theme/global.css";

initTheme();
installWorkspaceSync();

void window.api.settings.getGeneral().then((g) => {
  if (g?.themeId) applyThemeId(g.themeId);
  else if (g?.theme === "dark" || g?.theme === "light") applyTheme(g.theme);
});

interface ErrorBoundaryProps {
  children: React.ReactNode;
  name: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class RootErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  private recoveryTimer: number | null = null;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidMount() {
    this.recoveryTimer = window.setTimeout(() => {
      window.sessionStorage.removeItem("crabcode:provider-context-recovery");
      this.recoveryTimer = null;
    }, 1500);
  }

  componentWillUnmount() {
    if (this.recoveryTimer !== null) {
      window.clearTimeout(this.recoveryTimer);
    }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    if (
      /must be used within .*Provider/i.test(error.message) &&
      window.sessionStorage.getItem("crabcode:provider-context-recovery") !==
        "1"
    ) {
      window.sessionStorage.setItem("crabcode:provider-context-recovery", "1");
      window.location.reload();
      return;
    }
    console.error(
      `[RootErrorBoundary:${this.props.name}] Render error:`,
      error,
      errorInfo,
    );
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            padding: 24,
            background: "#181825",
            color: "#f38ba8",
            fontFamily: "monospace",
            height: "100vh",
          }}
        >
          <h2>CRITICAL: Window Render Error ({this.props.name})</h2>
          <pre
            style={{
              background: "#11111b",
              padding: 12,
              borderRadius: 6,
              whiteSpace: "pre-wrap",
            }}
          >
            {this.state.error?.toString()}
            {"\n"}
            {this.state.error?.stack}
          </pre>
          <button
            style={{
              marginTop: 12,
              padding: "8px 16px",
              background: "#89b4fa",
              color: "#11111b",
              border: "none",
              borderRadius: 4,
              cursor: "pointer",
              fontWeight: 600,
            }}
            onClick={() => window.location.reload()}
          >
            Reload Window
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function RendererReady({ children }: { children: React.ReactNode }): JSX.Element {
  React.useEffect(() => {
    const boot = document.getElementById("crabcode-boot");
    if (!boot) return;
    let removeTimer: number | null = null;
    const frame = window.requestAnimationFrame(() => {
      boot.classList.add("crabcode-boot--hidden");
      removeTimer = window.setTimeout(() => boot.remove(), 180);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (removeTimer !== null) window.clearTimeout(removeTimer);
    };
  }, []);
  return <>{children}</>;
}

const hash = window.location.hash.replace(/^#/, "");
const isEditorWindow = hash === "editor";
const isAgentWindow = hash === "agent";

function readStoredWorkspaceRoot(): string | undefined {
  try {
    const raw = localStorage.getItem("sreda.app.v3");
    if (!raw) return undefined;
    const state = JSON.parse(raw) as {
      activeRepositoryId?: string | null;
      repositories?: Array<{
        id: string;
        path?: string | null;
        source?: string;
      }>;
    };
    const active = state.repositories?.find(
      (repository) => repository.id === state.activeRepositoryId,
    );
    return active?.source === "ssh" ? undefined : (active?.path ?? undefined);
  } catch {
    return undefined;
  }
}

function EditorWindowWithProjectPlugins(): JSX.Element {
  const [workspaceRoot, setWorkspaceRoot] = React.useState(
    readStoredWorkspaceRoot,
  );
  React.useEffect(() => {
    const refresh = () => setWorkspaceRoot(readStoredWorkspaceRoot());
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return (
    <PluginProvider workspaceRoot={workspaceRoot}>
      <EditorWindow />
    </PluginProvider>
  );
}

const root = ReactDOM.createRoot(
  document.getElementById("root") as HTMLElement,
);

if (isEditorWindow) {
  root.render(
    <React.StrictMode>
      <RendererReady>
        <RootErrorBoundary name="EditorWindow">
          <EditorWindowWithProjectPlugins />
        </RootErrorBoundary>
      </RendererReady>
    </React.StrictMode>,
  );
} else if (isAgentWindow) {
  root.render(
    <React.StrictMode>
      <RendererReady>
        <RootErrorBoundary name="AgentWindow">
          <AgentWindow />
        </RootErrorBoundary>
      </RendererReady>
    </React.StrictMode>,
  );
} else {
  root.render(
    <React.StrictMode>
      <RendererReady>
        <RootErrorBoundary name="MainWindow">
          <I18nProvider>
            <App />
          </I18nProvider>
        </RootErrorBoundary>
      </RendererReady>
    </React.StrictMode>,
  );
}
import "./WorkspaceTheme.css"
