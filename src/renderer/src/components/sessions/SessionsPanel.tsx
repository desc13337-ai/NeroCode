import { memo } from "react";
import { FolderOpen, Plus } from "../icons/lucide";
import { useApp } from "../../state/AppContext";
import { emit as emitAppEvent } from "../../lib/appEvents";
import { PluginIcon } from "../icons/PluginIcon";
import { WorkspaceList } from "./WorkspaceList";
import "./SessionsPanel.css";
function SessionsPanelBase({ onProjects }: { onProjects?: () => void }) {
  const { state, createConversation, setView, openProject } = useApp();
  return (
    <aside className="sessions sessions--home">
      <nav className="sessions__home-nav" aria-label="Home actions">
        <button
          type="button"
          className="sessions__home-action"
          onClick={() => createConversation(state.activeRepositoryId)}
        >
          <span className="sessions__home-action-icon">
            <Plus size={19} strokeWidth={0.95} />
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
        <span>Projects</span>
        <button
          className="addFolder"
          title="Open project"
          onClick={() => void openProject()}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M8 13.5H3A1.5 1.5 0 0 1 1.5 12V3.5A1.5 1.5 0 0 1 3 2h3l2 2h4.5A1.5 1.5 0 0 1 14 5.5V7" />
            <path d="M9.5 11.5h6m-3-3v6" />
          </svg>
        </button>
      </div>
      <div className="sessions__body">
        <WorkspaceList />
      </div>
    </aside>
  );
}
export const SessionsPanel = memo(SessionsPanelBase);
