import { createPortal } from "react-dom";
import { useEffect } from "react";
import {
  Plus,
  FolderOpen,
  ListChecks,
  SlidersHorizontal,
} from "./components/icons/lucide";
import { useState, useSyncExternalStore } from "react";
import { useApp } from "./state/AppContext";
import "./Profile.css";

const names = [
  "Orbit",
  "Moss",
  "Milo",
  "Bloom",
  "Ember",
  "Aqua",
  "Sunny",
  "Nova",
];
const colors = [
  "#eae8e5",
  "#b4d2a7",
  "#b6a2df",
  "#ebaac4",
  "#eeaa81",
  "#91c7d7",
  "#efd183",
  "#bbc0ff",
];
function subscribe(update: () => void) {
  window.addEventListener("profile", update);
  window.addEventListener("storage", update);
  return () => {
    window.removeEventListener("profile", update);
    window.removeEventListener("storage", update);
  };
}
function useProfile() {
  const name = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem("nero.name") || "",
  );
  const agent = useSyncExternalStore(
    subscribe,
    () => Number(localStorage.getItem("nero.agent")) || 0,
  );
  return { name, agent };
}
export function saveProfile(agent: number, name: string) {
  localStorage.setItem("nero.name", name);
  localStorage.setItem("nero.agent", String(agent));
  window.dispatchEvent(new Event("profile"));
}
function Face({ id }: { id: number }) {
  return (
    <span
      aria-hidden
      className={"face f" + id}
      style={{ background: colors[id] }}
    />
  );
}
export function Signature() {
  const { agent } = useProfile();
  return (
    <div className="sig">
      <Face id={agent} />
      {names[agent]}
    </div>
  );
}
export function Greeting() {
  const { name } = useProfile();
  return <span>{name.trim() ? name.trim() + ", " : ""}Let’s get to work.</span>;
}
export function Picker({
  agent,
  pick,
  compact = false,
}: {
  compact?: boolean;
  agent: number;
  pick: (id: number) => void;
}) {
  return (
    <div className="picker">
      <div className="parade">
        {(compact ? [0, 1, 2, 3] : [-2, -1, 0, 1, 2]).map((n) => {
          const id = (agent + n + (compact && agent > 0 ? 7 : 8)) % 8;
          return (
            <button
              type="button"
              key={id}
              aria-label={names[id]}
              onClick={() => pick(id)}
            >
              <Face id={id} />
            </button>
          );
        })}
      </div>
      <div className="choices">
        {names.map((name, id) => (
          <button
            type="button"
            key={name}
            aria-pressed={id === agent}
            onClick={() => pick(id)}
          >
            <Face id={id} />
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
export function Profile() {
  const { name, agent } = useProfile();
  return (
    <div className="profile">
      <h2>Agents</h2>
      <p>
        A small cast of characters. Different shapes, different colors, a little
        life.
      </p>
      <Picker compact agent={agent} pick={(id) => saveProfile(id, name)} />
    </div>
  );
}
export function Projects({ close }: { close: () => void }) {
  const { state, openProject, selectProject } = useApp();
  return (
    <div className="gallery">
      <header>
        <h2>Projects</h2>
        <button className="primary" onClick={() => void openProject()}>
          New project
        </button>
        <button onClick={close}>✕</button>
      </header>
      <div>
        {state.repositories.map((r) => (
          <button
            key={r.id}
            onClick={() => {
              selectProject(r.id);
              close();
            }}
          >
            <i />
            <strong>{r.name}</strong>
            <small title={r.path ?? undefined}>{r.path}</small>
            <small>Chats · {r.conversationIds.length}</small>
          </button>
        ))}
      </div>
      {!state.repositories.length && (
        <p>Open a folder to start your first project.</p>
      )}
    </div>
  );
}

type Task = { text: string; role: string; done: boolean };
export function Cowork({ close }: { close: () => void }) {
  const { state, sendMessage, setView } = useApp();
  const [target, mount] = useState<HTMLElement | null>(null);
  useEffect(() => mount(document.getElementById("team-nav")), []);

  const key = "nero.tasks." + (state.activeRepositoryId ?? "local");
  const [intro, showIntro] = useState(!localStorage.getItem(key));
  const [tasks, set] = useState<Task[]>(() =>
    JSON.parse(localStorage.getItem(key) || "[]"),
  );
  function save(next: Task[]) {
    localStorage.setItem(key, JSON.stringify(next));
    set(next);
  }
  const nav =
    target &&
    createPortal(
      <nav className="team">
        <button
          onClick={() => {
            showIntro(false);
            setTimeout(
              () =>
                document
                  .querySelector<HTMLInputElement>(".board input[name]")
                  ?.focus(),
              50,
            );
          }}
        >
          <Plus size={17} />
          New task
        </button>
        <button onClick={() => showIntro(true)}>
          <FolderOpen size={17} />
          Overview
        </button>
        <button onClick={() => showIntro(false)}>
          <ListChecks size={17} />
          Tasks
        </button>
        <button onClick={() => setView("settings")}>
          <SlidersHorizontal size={17} />
          Settings
        </button>
        <small>Tasks</small>
        {tasks.map((task, i) => (
          <button
            key={i}
            onClick={() => {
              showIntro(false);
              requestAnimationFrame(() =>
                document
                  .querySelectorAll(".board article")
                  [i]?.scrollIntoView(),
              );
            }}
          >
            <Face id={i % 8} />
            {task.text}
          </button>
        ))}
      </nav>,
      target,
    );
  if (intro)
    return (
      <>
        {nav}
        <div className="pitch">
          <div />
          <h2>Cowork with Agents</h2>
          <p>
            Plan your project, assign a role to each task and send it to the
            current chat. Review each result before starting the next task.
          </p>
          <button onClick={() => showIntro(false)}>Open tasks</button>
        </div>
      </>
    );
  return (
    <div className="gallery board">
      {nav}
      <header>
        <h2>Cowork</h2>
        <button onClick={close}>✕</button>
      </header>
      <p>
        Send one task at a time to the current chat. Mark it done after review.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const text = String(data.get("task")).trim();
          if (text) {
            save([
              ...tasks,
              { text, role: String(data.get("role")), done: false },
            ]);
            e.currentTarget.reset();
          }
        }}
      >
        <select name="role">
          <option>Planner</option>
          <option>Developer</option>
          <option>Reviewer</option>
        </select>
        <input name="task" required placeholder="Describe a task" />
        <button className="primary">Add</button>
      </form>
      {tasks.map((task, i) => (
        <article key={i}>
          <input
            type="checkbox"
            checked={task.done}
            onChange={() =>
              save(
                tasks.map((t) =>
                  t === task ? { ...task, done: !task.done } : t,
                ),
              )
            }
          />
          <span style={{ textDecoration: task.done ? "line-through" : "none" }}>
            {task.role} · {task.text}
          </span>
          <button
            disabled={task.done}
            onClick={() => {
              sendMessage(task.role + " — " + task.text);
              close();
            }}
          >
            Send ↗
          </button>
          <button
            aria-label="Remove task"
            onClick={() => save(tasks.filter((t) => t !== task))}
          >
            ×
          </button>
        </article>
      ))}
    </div>
  );
}

export function ProfileName() {
  const { name, agent } = useProfile();
  return (
    <label className="profile">
      Your name{" "}
      <input
        maxLength={40}
        value={name}
        onChange={(e) => saveProfile(agent, e.target.value)}
      />
    </label>
  );
}
