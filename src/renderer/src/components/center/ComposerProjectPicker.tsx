import { useEffect, useRef, useState, type ComponentType } from "react";
import { Check, ChevronDown, Github, Plus, X } from "../icons/lucide";
import { useApp } from "../../state/AppContext";
import { useT } from "../../i18n";
import type { TKey } from "../../i18n/translations";
import { GithubPanel } from "./GithubPanel";
import { SshPanel } from "./SshPanel";
import { WorkspaceFolderIcon } from "../icons/WorkspaceIcons";

type RepoSource = "folder" | "github" | "ssh";
type SourceIcon = ComponentType<{
  size?: number | string;
  className?: string;
}>;

function SshGlyph({
  size = 14,
  className,
}: {
  size?: number | string;
  className?: string;
}): JSX.Element {
  const pixels = typeof size === "number" ? size : 14;
  return (
    <span
      className={className ? `ns__ssh-glyph ${className}` : "ns__ssh-glyph"}
      aria-hidden="true"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        flexShrink: 0,
        fontSize: Math.max(9, pixels - 3),
        lineHeight: 1,
      }}
    >
      &gt;_
    </span>
  );
}

const REPO_SOURCES: { id: RepoSource; key: TKey; icon: SourceIcon }[] = [
  { id: "folder", key: "chat.source.folder", icon: WorkspaceFolderIcon },
  { id: "github", key: "chat.source.github", icon: Github },
  { id: "ssh", key: "chat.source.ssh", icon: SshGlyph },
];

const SOURCE_ICON: Record<RepoSource, SourceIcon> = {
  folder: WorkspaceFolderIcon,
  github: Github,
  ssh: SshGlyph,
};

export function ComposerProjectPicker({
  menusDown = false,
}: {
  menusDown?: boolean;
}): JSX.Element {
  const t = useT();
  const { state, selectProject, openProject, deleteProject } = useApp();
  const activeRepo =
    state.repositories.find((repo) => repo.id === state.activeRepositoryId) ??
    null;
  const activeSource: RepoSource =
    activeRepo?.source === "github" || activeRepo?.source === "ssh"
      ? activeRepo.source
      : "folder";
  const ActiveIcon = SOURCE_ICON[activeSource];
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<RepoSource>(activeSource);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) setSource(activeSource);
  }, [activeSource, open]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent): void {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="ns__chip-wrap ns__project-picker" ref={rootRef}>
      <button
        type="button"
        className={`ns__project-picker-button${open ? " ns__project-picker-button--open" : ""}`}
        aria-label={t("status.switchProject")}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tip={t("status.switchProject")}
        onClick={() => setOpen((value) => !value)}
      >
        <ActiveIcon size={16} className="ns__project-picker-icon" />
        <span className="ns__project-picker-label">
          {activeRepo?.name ?? t("status.noProject")}
        </span>
        <ChevronDown
          size={13}
          className={`ns__project-picker-chevron ns__chevron${open ? " ns__chevron--open" : ""}`}
        />
      </button>

      {open && (
        <div
          className={`ns__menu ns__project-picker-menu${menusDown ? "" : " ns__menu--up"}`}
          role="menu"
        >
          <div className="ns__menu-tabs" role="tablist">
            {REPO_SOURCES.map((item) => {
              const SourceIcon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={source === item.id}
                  className={`ns__menu-tab${source === item.id ? " ns__menu-tab--on" : ""}`}
                  onClick={() => setSource(item.id)}
                >
                  <SourceIcon size={13} />
                  <span>{t(item.key)}</span>
                </button>
              );
            })}
          </div>
          <div className="ns__menu-sep" />

          {source === "folder" && (
            <>
              {state.repositories
                .filter((repo) => (repo.source ?? "folder") === "folder")
                .map((repo) => (
                  <div key={repo.id} className="ns__menu-row">
                    <button
                      type="button"
                      role="menuitem"
                      className="ns__menu-item ns__menu-item--main"
                      onClick={() => {
                        selectProject(repo.id);
                        setOpen(false);
                      }}
                    >
                      <WorkspaceFolderIcon size={16} />
                      <span className="ns__menu-label">{repo.name}</span>
                      {repo.id === state.activeRepositoryId && (
                        <Check size={13} />
                      )}
                    </button>
                    <button
                      type="button"
                      className="ns__menu-remove"
                      aria-label={t("chat.removeProject", { name: repo.name })}
                      data-tip={t("chat.removeFromList")}
                      onClick={(event) => {
                        event.stopPropagation();
                        deleteProject(repo.id);
                      }}
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
              <div className="ns__menu-sep" />
              <button
                type="button"
                role="menuitem"
                className="ns__menu-item"
                onClick={() => {
                  setOpen(false);
                  void openProject();
                }}
              >
                <Plus size={13} />
                <span className="ns__menu-label">{t("chat.openFolder")}</span>
              </button>
            </>
          )}

          {source === "github" && (
            <>
              {state.repositories
                .filter((repo) => repo.source === "github")
                .map((repo) => (
                  <div key={repo.id} className="ns__menu-row">
                    <button
                      type="button"
                      role="menuitem"
                      className="ns__menu-item ns__menu-item--main"
                      onClick={() => {
                        selectProject(repo.id);
                        setOpen(false);
                      }}
                    >
                      <Github size={14} />
                      <span className="ns__menu-label">{repo.name}</span>
                      {repo.id === state.activeRepositoryId && (
                        <Check size={13} />
                      )}
                    </button>
                    <button
                      type="button"
                      className="ns__menu-remove"
                      aria-label={t("chat.removeProject", { name: repo.name })}
                      data-tip={t("chat.removeFromList")}
                      onClick={(event) => {
                        event.stopPropagation();
                        deleteProject(repo.id);
                      }}
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
              <GithubPanel onOpened={() => setOpen(false)} />
            </>
          )}

          {source === "ssh" && (
            <>
              {state.repositories
                .filter((repo) => repo.source === "ssh")
                .map((repo) => (
                  <div key={repo.id} className="ns__menu-row">
                    <button
                      type="button"
                      role="menuitem"
                      className="ns__menu-item ns__menu-item--main"
                      onClick={() => {
                        selectProject(repo.id);
                        setOpen(false);
                      }}
                    >
                      <SshGlyph size={14} />
                      <span className="ns__menu-label">{repo.name}</span>
                      {repo.id === state.activeRepositoryId && (
                        <Check size={13} />
                      )}
                    </button>
                    <button
                      type="button"
                      className="ns__menu-remove"
                      aria-label={t("chat.removeProject", { name: repo.name })}
                      data-tip={t("chat.removeFromList")}
                      onClick={(event) => {
                        event.stopPropagation();
                        deleteProject(repo.id);
                      }}
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
              <SshPanel onOpened={() => setOpen(false)} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
