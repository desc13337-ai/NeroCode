import { useEffect, useState, type CSSProperties } from "react";
import "./loading-state.css";

export type LoadingStateVariant = "Drive" | "Dots" | "Orbit";

interface LoadingPattern {
  delays: Array<number | null>;
  duration: number;
  round: boolean;
}

export interface LoadingStateProps {
  label?: string;
  variant?: LoadingStateVariant;
  compact?: boolean;
  showElapsed?: boolean;
  className?: string;
}

const chevron = Array.from({ length: 9 }, (_, index) => {
  const row = Math.floor(index / 3);
  const column = index % 3;
  return (column + Math.abs(row - 1)) * 90;
});

const ORBIT_ORDER = [0, 1, 2, 5, 8, 7, 6, 3];
const orbit = Array.from({ length: 9 }, (_, index) => {
  const order = ORBIT_ORDER.indexOf(index);
  return order === -1 ? null : order * 110;
});

const PATTERNS: Record<LoadingStateVariant, LoadingPattern> = {
  Drive: { delays: chevron, duration: 650, round: false },
  Dots: { delays: chevron, duration: 650, round: true },
  Orbit: { delays: orbit, duration: 950, round: false },
};

function formatElapsed(deciseconds: number): string {
  const total = deciseconds / 10;
  if (total < 60) return `${total.toFixed(1)}s`;
  return `${Math.floor(total / 60)}m ${(total % 60).toFixed(1)}s`;
}

function useElapsed(enabled: boolean): string {
  const [deciseconds, setDeciseconds] = useState(0);

  useEffect(() => {
    setDeciseconds(0);
    if (!enabled) return undefined;
    const timer = window.setInterval(
      () => setDeciseconds((current) => current + 1),
      100,
    );
    return () => window.clearInterval(timer);
  }, [enabled]);

  return formatElapsed(deciseconds);
}

 
export default function LoadingState({
  label = "Churning",
  variant = "Drive",
  compact = false,
  showElapsed = !compact,
  className = "",
}: LoadingStateProps): JSX.Element {
  const elapsed = useElapsed(showElapsed);
  const { delays, duration, round } = PATTERNS[variant];
  const rootClassName = [
    "loading-state",
    compact ? "loading-state--compact" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span
      className={rootClassName}
      role="status"
      aria-live={compact ? undefined : "polite"}
      aria-label={showElapsed ? `${label}, ${elapsed}` : label}
      data-tip={compact ? label : undefined}
    >
      <span className="loading-state__grid" aria-hidden="true">
        {delays.map((delay, index) => {
          const style = {
            "--loading-delay": `${delay ?? 0}ms`,
            "--loading-duration": `${duration}ms`,
          } as CSSProperties;
          return (
            <span
              key={index}
              className={`loading-state__pixel${round ? " loading-state__pixel--round" : ""}${delay === null ? " loading-state__pixel--idle" : ""}`}
              style={style}
            />
          );
        })}
      </span>
      {!compact && <span className="loading-state__label">{label}</span>}
      {!compact && showElapsed && (
        <span className="loading-state__elapsed" aria-hidden="true">
          {elapsed}
        </span>
      )}
    </span>
  );
}
