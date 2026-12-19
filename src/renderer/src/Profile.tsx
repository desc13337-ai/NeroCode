import {WorkspaceList} from "./components/sessions/WorkspaceList"
import { createPortal } from "react-dom";
import { useEffect } from "react";
import {
  Plus,
  FolderOpen,
  ListChecks,
  SlidersHorizontal,
} from "./components/icons/lucide";
import { memo, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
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
const visibleFaces = new Set<HTMLElement>();
let frame=0, signatures=0;
let pointerX=0,pointerY=0;
function gaze(e:PointerEvent){
  if(!visibleFaces.size)return;
  pointerX=e.clientX;
  pointerY=e.clientY;
  if(frame)return;
  frame=requestAnimationFrame(()=>{
    frame=0;
    const positions=Array.from(visibleFaces,face=>[face,face.getBoundingClientRect()] as const);
    for(const [face,rect] of positions){
      const x=pointerX-rect.left-rect.width/2,y=pointerY-rect.top-rect.height/2;
      const distance=Math.max(140,Math.hypot(x,y));
      const dx=(x/distance).toFixed(2),dy=(y/distance).toFixed(2);
      if(face.style.getPropertyValue("--look-x")!==dx)face.style.setProperty("--look-x",dx);
      if(face.style.getPropertyValue("--look-y")!==dy)face.style.setProperty("--look-y",dy);
    }
  });
}
export const Signature=memo(function Signature() {
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const face=ref.current?.querySelector<HTMLElement>(".face");
    if(!face || matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    const observer=new IntersectionObserver(([entry])=>{
      if(entry.isIntersecting)visibleFaces.add(face);
      else visibleFaces.delete(face);
    });
    observer.observe(face);
    if(++signatures===1) window.addEventListener("pointermove",gaze);
    return ()=>{
      observer.disconnect();
      visibleFaces.delete(face);
      if(--signatures===0) window.removeEventListener("pointermove",gaze);
    };
  },[]);
  const { agent } = useProfile();
  return (
    <div ref={ref} className="sig">
      <Face id={agent} />
      {names[agent]}
    </div>
  );
});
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
  const track=useRef<HTMLDivElement>(null);
  const previous=useRef(agent);
  useLayoutEffect(()=>{
    const steps=(agent-previous.current+12)%8-4;
    previous.current=agent;
    if(!steps || !track.current || matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    const buttons=Array.from(track.current.children);
    const offset=steps*(buttons[1] as HTMLElement).offsetWidth;
    for(const button of buttons){
      const motion=button.getAnimations().find(a=>a.id==="parade");
      const current=motion?parseFloat(getComputedStyle(button).translate)||0:0;
      motion?.cancel();
      button.animate([{translate:(offset+current)+"px 0"},{translate:"0px 0"}],
        {duration:420+Math.abs(steps)*75,easing:"cubic-bezier(.22,.75,.19,1)",id:"parade"});
    }
  },[agent]);
  return (
    <div className="picker">
      <div className="parade" ref={track}>
        {Array.from({length:compact?16:17},(_,index)=>index-8).map((n) => {
          const id = (agent + n + 8) % 8;
          return (
            <button
              type="button"
              key={n}
              tabIndex={Math.abs(n)>1?-1:0}
              aria-hidden={Math.abs(n)>2}
              data-current={n===0}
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
  const { state, selectConversation } = useApp();
  const [recent,setRecent]=useState(false);
  const items=Object.values(state.conversations).filter(c=>!c.closed).sort((a,b)=>b.updatedAt-a.updatedAt);
  return (
    <div className="gallery">
      <header>
        <h2>{recent?"Недавние":"Projects"}</h2>
        <button className="primary" onClick={()=>setRecent(!recent)}>
          {recent?"Проекты":"Недавние"}
        </button>
        <button onClick={close}>×</button>
      </header>
      {recent ? <section className="recentChats">
        {!items.length && <p>Пока нет недавних чатов.</p>}
        {items.map(c=><button key={c.id} onClick={()=>{selectConversation(c.id);close()}}>
          <span>{c.title}</span><small>{state.repositories.find(r=>r.id===c.repositoryId)?.name}</small>
          <time>{new Date(c.updatedAt).toLocaleString("ru-RU")}</time>
        </button>)}
      </section> : <WorkspaceList close={close}/>}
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
            Г—
          </button>
        </article>
      ))}
    </div>
  );
}

export function ProfileName() {
  const { name, agent } = useProfile();
  return (
    <label className="profileName">
      <input
        aria-label="Your name" maxLength={40}
        value={name}
        onChange={(e) => saveProfile(agent, e.target.value)}
      />
    </label>
  );
}
