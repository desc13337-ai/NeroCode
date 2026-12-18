import { move } from "../../lib/move";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { FolderOpen, Folder, Plus, Pin, X } from "../icons/lucide";
import { ContextMenu } from "../sidebar/ContextMenu";
import { useApp } from "../../state/AppContext";
import { useT } from "../../i18n";
import { usePersistentState } from "../../lib/uiPersist";
import "./Workspace.css";

const key = "nero.sidebar.order";
function subscribe(update: () => void) {
  window.addEventListener("storage", update);
  window.addEventListener(key, update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener(key, update);
  };
}
function readOrder() {
  const raw = localStorage.getItem(key);
  return raw || "{}";
}
function Name({ name, done }: { name: string; done: (v: string) => void }) {
  return (
    <input
      className="session__rename"
      autoFocus
      defaultValue={name}
      onFocus={(e) => e.target.select()}
      onBlur={(e) => done(e.target.value.trim())}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.currentTarget.value = name;
          e.currentTarget.blur();
        }
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}
type Target = { id: string; project: boolean };
export function WorkspaceList({ close }: { close?: () => void }) {
  const {
    state,
    selectProject,
    selectConversation,
    createConversation,
    renameProject,
    renameConversation,
    closeChat,
    deleteConversation,
    togglePinConversation,
    runningConversationIds,
  } = useApp();
  const t = useT();
  const [folded, fold] = usePersistentState<string[]>("folders.folded", []);
  const orderValue: Record<string, string[]> = JSON.parse(
    useSyncExternalStore(subscribe, readOrder),
  );
  const hiddenIds = orderValue.hidden ?? [];
  function toggleHidden(id: string) {
    const hidden = hiddenIds.includes(id)
      ? hiddenIds.filter((x) => x !== id)
      : [...hiddenIds, id];
    localStorage.setItem(key, JSON.stringify({ ...orderValue, hidden }));
    window.dispatchEvent(new Event(key));
  }

  const [editing, edit] = useState<string>();
  const [menu, show] = useState<Target & { x: number; y: number }>();
  const [history, expand] = useState<string>();
  const order = orderValue;
  function sorted<T extends { id: string }>(group: string, items: T[]) {
    const ids = order[group] || [];
    return items.slice().sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  }
  function drag(group: string, ids: string[], id: string) {
    return {
      draggable: !editing,
      onDragStart: (e: React.DragEvent) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData(
          "application/x-nero",
          JSON.stringify([group, id]),
        );
      },
      onDragOver: (e: React.DragEvent) => {
        if (e.dataTransfer.types.includes("application/x-nero")) {
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.classList.add("insertAt");
        }
      },
      onDragEnd: (e: React.DragEvent) =>
        e.currentTarget.classList.remove("insertAt"),
      onDragLeave: (e: React.DragEvent) =>
        e.currentTarget.classList.remove("insertAt"),
      onDrop: (e: React.DragEvent) => {
        e.stopPropagation();
        e.preventDefault();
        e.currentTarget.classList.remove("insertAt");
        const raw = e.dataTransfer.getData("application/x-nero");
        if (!raw) return;
        const [src, from] = JSON.parse(raw);
        if (src !== group || !ids.includes(from)) return;
        localStorage.setItem(
          key,
          JSON.stringify({
            ...order,
            [group]: move(ids, ids.indexOf(from), ids.indexOf(id)),
          }),
        );
        window.dispatchEvent(new Event(key));
      },
    };
  }
  const projects = sorted("projects", state.repositories);
  const pids = projects.map((p) => p.id);
  const chats = Object.values(state.conversations);
  function rows(repo: string | null) {
    return sorted(
      repo ?? "none",
      chats
        .filter((c) => (c.repositoryId ?? null) === repo && !c.closed)
        .sort((a, b) => b.createdAt - a.createdAt),
    ).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
  }
  function hide(id: string) {
    const c = state.conversations[id];
    if (!c) return;
    const list = rows(c.repositoryId),
      i = list.findIndex((r) => r.id === id);
    closeChat(id, list[i + 1]?.id ?? list[i - 1]?.id ?? null);
  }
  function context(e: React.MouseEvent, id: string, project: boolean) {
    e.preventDefault();
    e.stopPropagation();
    show({ id, project, x: e.clientX, y: e.clientY });
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (!(e.ctrlKey && e.code === "KeyM") && e.key !== "F2") return;
      if (
        (e.target as HTMLElement)?.closest?.(".ceditor,.terminal,.xterm") ||
        state.view === "settings" ||
        document.querySelector(
          ".plugins-manager-modal,.welcome,.board,.pitch",
        ) ||
        (!close && document.querySelector(".projectGrid"))
      )
        return;
      const id =
        menu?.id ??
        (document.activeElement?.closest("[data-rename]") as HTMLElement)
          ?.dataset.rename ??
        ((!close && state.activeConversationId) || state.activeRepositoryId);
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      show(undefined);
      fold((a) =>
        a.filter(
          (v) => v !== (state.conversations[id]?.repositoryId ?? "none"),
        ),
      );
      edit(id);
    }
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [
    menu,
    close,
    state.view,
    state.activeConversationId,
    state.activeRepositoryId,
  ]);
  const popup =
    menu &&
    createPortal(
      <ContextMenu
        x={menu.x}
        y={menu.y}
        variant="plain"
        onClose={() => show(undefined)}
        items={[
          {
            label: "Изменить название",
            shortcut: "Ctrl+M",
            onClick: () => edit(menu.id),
          },
          ...(menu.project
            ? [
                {
                  label: hiddenIds.includes(menu.id)
                    ? "Показать слева"
                    : "Скрыть слева",
                  onClick: () => toggleHidden(menu.id),
                },
                {
                  label: "Новый чат",
                  onClick: () => {
                    selectProject(menu.id);
                    createConversation(menu.id);
                    fold((a) => a.filter((x) => x !== menu.id));
                    close?.();
                  },
                },
              ]
            : [
                {
                  label: state.conversations[menu.id]?.pinned
                    ? t("sessions.unpin")
                    : t("sessions.pin"),
                  onClick: () => togglePinConversation(menu.id),
                },
                { label: "Закрыть чат", onClick: () => hide(menu.id) },
                {
                  label: t("sessions.delete"),
                  danger: true,
                  onClick: () => deleteConversation(menu.id),
                },
              ]),
        ]}
      />,
      document.body,
    );
  function title(id: string, name: string, project: boolean) {
    return (
      <Name
        name={name}
        done={(v) => {
          if (v && v !== name)
            (project ? renameProject : renameConversation)(id, v);
          edit(undefined);
        }}
      />
    );
  }
  if (close)
    return (
      <div className="projectGrid">
        {popup}
        {projects.map((r) => {
          const count = chats.filter((c) => c.repositoryId === r.id).length;
          return (
            <div
              key={r.id}
              {...drag("projects", pids, r.id)}
              onContextMenu={(e) => context(e, r.id, true)}
            >
              <button
                data-rename={r.id}
                onClick={() => {
                  if (hiddenIds.includes(r.id)) toggleHidden(r.id);
                  selectProject(r.id);
                  close();
                }}
              >
                <i data-pages={Math.min(count, 3)} />
                {editing !== r.id && <strong>{r.name}</strong>}
                <small title={r.path ?? undefined}>{r.path}</small>
                {count > 0 && <small>Chats · {count}</small>}
              </button>
              {editing === r.id && title(r.id, r.name, true)}
            </div>
          );
        })}
      </div>
    );
  return (
    <>
      {popup}
      {[...projects, { id: null, name: "No project" }].map((r) => {
        const id = r.id ?? "none",
          list = rows(r.id),
          hidden = chats.filter(
            (c) => (c.repositoryId ?? null) === r.id && c.closed,
          );
        if (hiddenIds.includes(id) || (!r.id && !list.length && !hidden.length))
          return null;
        const collapsed = folded.includes(id);
        return (
          <div key={id} className="repo">
            <div
              className="workspaceRow"
              {...drag("projects", pids, id)}
              onContextMenu={(e) => r.id && context(e, id, true)}
            >
              {editing === id ? (
                title(id, r.name, true)
              ) : (
                <button
                  data-rename={r.id ?? undefined}
                  aria-expanded={!collapsed}
                  onClick={() => {
                    fold((a) =>
                      a.includes(id)
                        ? a.filter((x) => x !== id)
                        : r.id && r.id !== state.activeRepositoryId
                          ? a
                          : [...a, id],
                    );
                    if (r.id && r.id !== state.activeRepositoryId)
                      selectProject(id);
                  }}
                >
                  {collapsed ? <Folder size={16} /> : <FolderOpen size={16} />}
                  <span>{r.name}</span>
                </button>
              )}
              <button
                title="Новый чат"
                onClick={() => {
                  fold((a) => a.filter((x) => x !== id));
                  createConversation(r.id);
                }}
              >
                <Plus size={15} />
              </button>
            </div>
            {!collapsed && (
              <div className="chatRows">
                {list.map((c) => (
                  <div
                    key={c.id}
                    {...drag(
                      id,
                      list.map((x) => x.id),
                      c.id,
                    )}
                    className={
                      "workspaceRow chatRow" +
                      (state.activeConversationId === c.id ? " current" : "")
                    }
                    onContextMenu={(e) => context(e, c.id, false)}
                  >
                    {editing === c.id ? (
                      title(c.id, c.title, false)
                    ) : (
                      <button
                        data-rename={c.id}
                        onAuxClick={(e) => {
                          if (e.button === 1) hide(c.id);
                        }}
                        onClick={() => selectConversation(c.id)}
                      >
                        {runningConversationIds.includes(c.id) && <b>•••</b>}
                        <span>{c.title}</span>
                        {c.pinned && <Pin size={12} />}
                      </button>
                    )}
                    <button title="Закрыть чат" onClick={() => hide(c.id)}>
                      <X size={14} />
                    </button>
                  </div>
                ))}
                {!!hidden.length && (
                  <button
                    className="archive"
                    onClick={() => expand(history === id ? undefined : id)}
                  >
                    Закрытые · {hidden.length}
                  </button>
                )}
                {history === id &&
                  hidden.map((c) => (
                    <button
                      key={c.id}
                      className="archive"
                      onClick={() => selectConversation(c.id)}
                    >
                      ↶ {c.title}
                    </button>
                  ))}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
