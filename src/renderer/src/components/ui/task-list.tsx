import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CheckCircle2, ChevronDown, ListChecks } from "../icons/lucide";
import type { AgentPlanItem } from "../../domain/types";
import { useT } from "../../i18n";
import "./task-list.css";

export interface TaskListProps {
  items: AgentPlanItem[];
  streaming?: boolean;
  className?: string;
}

/** All three state glyphs are stacked, so a status change cross-fades in place. */
function icon(on?: boolean, strong?: boolean): string {
  return [
    "task-list__icon",
    on && "task-list__icon--on",
    strong && "task-list__icon--strong",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Pending: a thin outline ring. */
function CircleIcon({ on }: { on?: boolean }): JSX.Element {
  return (
    <svg className={icon(on)} viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/**
 * In progress: the ring opens into an arc that spins. The animation lives on
 * the SVG child, because .task-list__icon already owns a translate transform
 * for centering and a rotate on the same element would cancel it out.
 */
function SpinnerIcon({ on }: { on?: boolean }): JSX.Element {
  return (
    <svg className={icon(on, true)} viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <circle
        className="task-list__spinner"
        cx="12"
        cy="12"
        r="9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeDasharray="34 23"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CheckIcon({ on }: { on?: boolean }): JSX.Element {
  return (
    <svg className={icon(on)} viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path
        d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** One character slot that rolls the old glyph up and the new one in on change. */
function RollDigit({ char }: { char: string }): JSX.Element {
  const previous = useRef(char);
  const [roll, setRoll] = useState<{ from: string; to: string } | null>(null);
  const [up, setUp] = useState(false);

  useEffect(() => {
    if (char === previous.current) return;
    const from = previous.current;
    previous.current = char;
    setRoll({ from, to: char });
    setUp(false);
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(() => setUp(true)),
    );
    const done = window.setTimeout(() => setRoll(null), 380);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(done);
    };
  }, [char]);

  if (!roll) return <span className="task-list__roll-digit">{char}</span>;
  return (
    <span className="task-list__roll-digit">
      <span
        className={`task-list__roll-inner${up ? " task-list__roll-inner--up" : ""}`}
      >
        <span>{roll.from}</span>
        <span>{roll.to}</span>
      </span>
    </span>
  );
}

function RollingCount({ value }: { value: string }): JSX.Element {
  return (
    <span className="task-list__count" aria-label={value}>
      {value.split("").map((char, index) => (
        <RollDigit char={char} key={index} />
      ))}
    </span>
  );
}

export default function TaskList({
  items,
  streaming = false,
  className = "",
}: TaskListProps): JSX.Element | null {
  const t = useT();
  const [collapsed, setCollapsed] = useState(false);
  const completed = items.filter((item) => item.status === "completed").length;
  const inProgress = items.filter((item) => item.status === "in_progress").length;
  const pending = items.length - completed - inProgress;
  const allDone = items.length > 0 && completed === items.length;
  const running = inProgress > 0;
  const progress = items.length ? Math.round((completed / items.length) * 100) : 0;

  useEffect(() => {
    if (streaming && !allDone) setCollapsed(false);
  }, [allDone, items, streaming]);

  if (items.length === 0) return null;

  const rootClassName = ["task-list", className].filter(Boolean).join(" ");

  /* Header summary, e.g. "2 done · 1 in progress · 3 pending". Empty states are
     skipped, and the numbers keep the rolling-digit animation. */
  const summaryParts: JSX.Element[] = [];
  if (completed > 0) {
    summaryParts.push(
      <span className="task-list__summary-part" key="done">
        <RollingCount value={String(completed)} /> {t("plan.done")}
      </span>,
    );
  }
  if (inProgress > 0) {
    summaryParts.push(
      <span className="task-list__summary-part" key="active">
        <RollingCount value={String(inProgress)} /> {t("plan.inProgress")}
      </span>,
    );
  }
  if (pending > 0) {
    summaryParts.push(
      <span className="task-list__summary-part" key="pending">
        <RollingCount value={String(pending)} /> {t("plan.pending")}
      </span>,
    );
  }

  return (
    <div className={rootClassName}>
      <button
        type="button"
        className="task-list__head"
        aria-expanded={!collapsed}
        aria-label={t("plan.toggle")}
        onClick={() => setCollapsed((value) => !value)}
      >
        <span className="task-list__head-icons" aria-hidden="true">
          {allDone ? (
            <CheckCircle2 className="task-list__head-check" size={16} />
          ) : running ? (
            <span
              className="task-list__head-pie"
              style={{ "--task-list-progress": `${progress}%` } as CSSProperties}
            >
              <svg className="task-list__head-pie-ring" viewBox="0 0 24 24">
                <circle
                  cx="12"
                  cy="12"
                  r="10.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeDasharray="2.2 4.4"
                  strokeLinecap="round"
                />
              </svg>
            </span>
          ) : (
            <ListChecks className="task-list__head-list" size={16} />
          )}
        </span>
        <span className="task-list__title">{t("plan.tasks")}</span>
        <span className="task-list__summary">{summaryParts}</span>
        <ChevronDown
          className={`task-list__chevron${collapsed ? " task-list__chevron--collapsed" : ""}`}
          size={14}
        />
      </button>

      <div
        className={`task-list__collapsible${collapsed ? " task-list__collapsible--collapsed" : ""}`}
        aria-hidden={collapsed}
      >
        <div className="task-list__inner">
          <ul className="task-list__items" aria-live="polite">
            {items.map((item, index) => {
              const done = item.status === "completed";
              const active = item.status === "in_progress";
              return (
                <li
                  className={`task-list__item task-list__item--${item.status}`}
                  key={item.id}
                  style={{ "--task-list-index": index } as CSSProperties}
                >
                  <span className="task-list__item-icon" aria-hidden="true">
                    <CircleIcon on={!done && !active} />
                    <SpinnerIcon on={active} />
                    <CheckIcon on={done} />
                  </span>
                  <span className="task-list__label" data-label={item.label}>
                    {item.label}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
