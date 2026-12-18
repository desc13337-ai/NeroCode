import { useState, useLayoutEffect, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import type { ChatTools } from "../../../../shared/chatTools";
import { useApp } from "../../state/AppContext";
import { usePlugins } from "../../state/PluginContext";
import { emit, queueSettingsSection } from "../../lib/appEvents";
import {
  Globe,
  Paperclip,
  ChevronLeft,
  ChevronRight,
  Puzzle,
  Server,
  Check,
} from "../icons/lucide";
import { PluginIcon } from "../icons/PluginIcon";

type Group = "skills" | "plugins" | "mcp";
type Item = { id: string; name: string; disabled?: boolean };
export function ChatToolsMenu({
  anchor,
  tools,
  web,
  upload,
  close,
  skills,
}: {
  anchor: HTMLElement | null;
  tools: ChatTools;
  web: boolean;
  upload: () => void;
  close: () => void;
  skills: { name: string }[];
}) {
  const { configureChat, setView } = useApp();
  const { plugins } = usePlugins();
  const [group, select] = useState<Group>();
  const [servers, setServers] = useState<Item[]>([]);
  const [error, setError] = useState(false);
  const [query, search] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const ru = document.documentElement.lang === "ru";
  const names = {
    skills: ru ? "Навыки" : "Skills",
    plugins: ru ? "Плагины" : "Plugins",
    mcp: "MCP",
  };
  const items: Record<Group, Item[]> = {
    skills: skills.map(({ name }) => ({ id: name, name })),
    plugins: plugins.map((p) => ({
      id: p.id,
      name: p.displayName || p.name,
      disabled: !p.enabled,
    })),
    mcp: [
      ...servers,
      ...plugins.flatMap((p) =>
        p.mcpServers.map((name) => ({
          name,
          id: "plugin:" + name,
          disabled: !p.enabled || tools.plugins?.includes(p.id),
        })),
      ),
    ],
  };
  useEffect(() => {
    let cancelled = false;
    window.api.mcp
      .list()
      .then((rows) => {
        if (!cancelled)
          setServers(
            rows.map((s) => ({ id: s.id, name: s.name, disabled: !s.enabled })),
          );
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !anchor) return;
    function position() {
      if (!node || !anchor) return;
      const r = anchor.getBoundingClientRect();
      const up = r.top > innerHeight - r.bottom;
      node.style.maxHeight =
        Math.max(100, (up ? r.top : innerHeight - r.bottom) - 16) + "px";
      node.style.left =
        Math.max(8, Math.min(innerWidth - node.offsetWidth - 8, r.left)) + "px";
      node.style.top =
        (up ? r.top - node.offsetHeight - 6 : r.bottom + 6) + "px";
    }
    const observer = new ResizeObserver(position);
    observer.observe(node);
    observer.observe(anchor);
    window.addEventListener("resize", position);
    position();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
    };
  }, [anchor]);
  function enabled(g: Group, item: Item) {
    return !item.disabled && !tools[g]?.includes(item.id);
  }
  function manage(g: Group) {
    close();
    if (g === "plugins") {
      emit("plugins:open", undefined);
      return;
    }
    queueSettingsSection(g);
    setView("settings");
    emit("settings:section", { section: g });
  }
  const visible = group
    ? items[group].filter((i) =>
        i.name.toLowerCase().includes(query.toLowerCase()),
      )
    : [];
  return createPortal(
    <div
      ref={ref}
      className="chatToolsMenu"
      role="dialog"
      aria-label="Инструменты чата"
    >
      {!group ? (
        <>
          <small>{ru ? "Только для этого чата" : "This chat only"}</small>
          <button
            onClick={() => configureChat({ ...tools, web: !web })}
            role="switch"
            aria-checked={web}
          >
            <Globe size={16} />
            Web
            <i />
          </button>
          <button
            onClick={() => {
              close();
              upload();
            }}
          >
            <Paperclip size={16} />
            {ru ? "Загрузить файлы" : "Upload files"}
          </button>
          <hr />
          {(["skills", "plugins", "mcp"] as const).map((g) => (
            <button
              key={g}
              data-group={g}
              onClick={() => {
                search("");
                select(g);
              }}
            >
              {g === "skills" ? (
                <Puzzle size={16} />
              ) : g === "plugins" ? (
                <PluginIcon size={16} />
              ) : (
                <Server size={16} />
              )}
              {names[g]}
              <span>
                {items[g].filter((i) => enabled(g, i)).length} /{" "}
                {items[g].length}
              </span>
              <ChevronRight size={14} />
            </button>
          ))}
        </>
      ) : (
        <>
          <button onClick={() => select(undefined)}>
            <ChevronLeft size={16} />
            {names[group]}
          </button>
          {items[group].length > 5 && (
            <input
              placeholder={ru ? "Поиск" : "Search"}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          )}
          {items[group].some((i) => !i.disabled) && (
            <div className="toolBatch">
              <button onClick={() => configureChat({ ...tools, [group]: [] })}>
                {ru ? "Включить все" : "Enable all"}
              </button>
              <button
                onClick={() =>
                  configureChat({
                    ...tools,
                    [group]: items[group].map((i) => i.id),
                  })
                }
              >
                {ru ? "Отключить все" : "Disable all"}
              </button>
            </div>
          )}
          <div className="toolChoices">
            {!visible.length && (
              <small>
                {group === "mcp" && error
                  ? "Ошибка загрузки"
                  : query
                    ? ru
                      ? "Нет совпадений"
                      : "No matches"
                    : ru
                      ? "Пока ничего не добавлено"
                      : "Nothing added yet"}
              </small>
            )}
            {visible.map((item) => (
              <button
                key={item.id}
                disabled={item.disabled}
                role="checkbox"
                aria-checked={enabled(group, item)}
                onClick={() => {
                  const before = tools[group] ?? [];
                  configureChat({
                    ...tools,
                    [group]: enabled(group, item)
                      ? [...before, item.id]
                      : before.filter((id) => id !== item.id),
                  });
                }}
              >
                <b>{item.name}</b>
                {item.disabled ? (
                  <span>{ru ? "Выкл. глобально" : "Unavailable"}</span>
                ) : enabled(group, item) ? (
                  <Check size={16} />
                ) : null}
              </button>
            ))}
          </div>
          <hr />
          <button onClick={() => manage(group)}>
            {ru ? "Настроить" : "Manage"} {names[group]}
            <ChevronRight size={14} />
          </button>
        </>
      )}
    </div>,
    document.body,
  );
}
