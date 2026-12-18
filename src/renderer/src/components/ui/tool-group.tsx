import {
  memo,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import "./tool-group.css";

export type ToolGroupState = "completed" | "pending" | "interrupted";

export interface ToolGroupItem {
  id: string;
  content: ReactNode;
  isError?: boolean;
}

export interface ToolGroupProps {
  state?: ToolGroupState;
  items?: ToolGroupItem[];
  completeLabel: string;
  shimmerLabel?: string;
  interruptedLabel: string;
  summary?: string;
  elapsedTime?: string;
  defaultOpen?: boolean;
  maxVisibleTools?: number;
  showElapsed?: boolean;
  className?: string;
}

export const ToolGroup = memo(function ToolGroup({
  state = "completed",
  items = [],
  completeLabel,
  shimmerLabel,
  interruptedLabel,
  summary,
  elapsedTime,
  defaultOpen,
  maxVisibleTools = 5,
  showElapsed = true,
  className = "",
}: ToolGroupProps): JSX.Element {
  const isPending = state === "pending";
  const isInterrupted = state === "interrupted";
  const hasItems = items.length > 0;
  const [expanded, setExpanded] = useState(
    defaultOpen ?? (isPending && hasItems),
  );
  const [visibleCount, setVisibleCount] = useState(
    isPending ? Math.min(1, items.length) : items.length,
  );
  const listRef = useRef<HTMLDivElement>(null);
  const userToggled = useRef(false);

  useEffect(() => {
    if (!isPending) {
      setVisibleCount(items.length);
      return undefined;
    }
    if (items.length === 0) {
      setVisibleCount(0);
      return undefined;
    }

    setVisibleCount((current) => Math.min(items.length, Math.max(1, current)));
    const interval = window.setInterval(() => {
      setVisibleCount((current) => {
        const next = Math.min(items.length, current + 1);
        if (next >= items.length) window.clearInterval(interval);
        return next;
      });
    }, 450);
    return () => window.clearInterval(interval);
  }, [isPending, items.length]);

  useEffect(() => {
    if (isPending && hasItems && !userToggled.current) setExpanded(true);
  }, [hasItems, isPending]);

  useEffect(() => {
    if (!isPending || !listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [isPending, visibleCount]);

  const visibleItems = isPending
    ? items.slice(0, Math.max(visibleCount, 0))
    : items;
  const shouldScroll = isPending && visibleItems.length > 4;
  const stateClass = isInterrupted ? "error" : isPending ? "running" : "done";
  const headerLabel = isInterrupted
    ? interruptedLabel
    : isPending
      ? (shimmerLabel ?? completeLabel)
      : completeLabel;
  const rootClassName = [
    "task-group",
    `task-group--${stateClass}`,
    expanded && "task-group--open",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  const listStyle = shouldScroll
    ? ({
        "--task-group-stream-height": `${Math.max(1, maxVisibleTools) * 28}px`,
      } as CSSProperties)
    : undefined;

  return (
    <section className={rootClassName}>
      <button
        type="button"
        className="task-group__head"
        disabled={!hasItems}
        aria-expanded={hasItems ? expanded : undefined}
        onClick={() => {
          if (!hasItems) return;
          userToggled.current = true;
          setExpanded((value) => !value);
        }}
      >
        <span
          className="task-group__title"
          aria-live={isPending ? "polite" : undefined}
        >
          {headerLabel}
        </span>
        {summary && <span className="task-group__summary">{summary}</span>}
        {showElapsed && elapsedTime && (
          <span className="task-group__duration">{elapsedTime}</span>
        )}
      </button>
      {hasItems && (
        <div className="task-group__collapse" aria-hidden={!expanded}>
          <div className="task-group__list-shell">
            {shouldScroll && (
              <div className="task-group__mask" aria-hidden="true" />
            )}
            <div
              ref={listRef}
              className={`task-group__body${shouldScroll ? " task-group__body--scroll" : ""}`}
              style={listStyle}
            >
              {visibleItems.map((item, index) => (
                <div
                  className={`task-group__action${item.isError ? " task-group__action--error" : ""}${isPending && index === visibleItems.length - 1 ? " task-group__action--active" : ""}`}
                  key={item.id}
                >
                  {item.content}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
});
