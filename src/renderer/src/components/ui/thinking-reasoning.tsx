import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "../icons/lucide";
import { useT } from "../../i18n";
import "./thinking-reasoning.css";

const styles = {
  root: "trr-root",
  header: "trr-header",
  clickable: "trr-clickable",
  expanded: "trr-expanded",
  label: "trr-label",
  verb: "trr-verb",
  shimmer: "trr-shimmer",
  chevron: "trr-chevron",
  collapsible: "trr-collapsible",
  collapsed: "trr-collapsed",
  inner: "trr-inner",
  viewport: "trr-viewport",
  stream: "trr-stream",
  sentence: "trr-sentence",
  pending: "trr-pending",
} as const;

// The 180px cap lives in thinking-reasoning.css so the text is laid out by the
// browser; only the soft fades and the fold-away beat are computed here.
const FADE = 16;
const COLLAPSE_BEAT = 360;

export interface ThinkingReasoningProps {
  content?: string;
  streaming?: boolean;
  startedAt?: number;
  durationMs?: number;
  className?: string;
}

function prefersReducedMotion(): boolean {
  return Boolean(
    typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );
}

function cleanReasoning(content: string): string {
  return content
    .replace(/<\/?(?:thinking|analysis)>/giu, "")
    .replace(/\r\n?/gu, "\n")
    .trim();
}

/**
 * One paragraph per sentence keeps the live reveal readable: finished lines stay
 * put while only the trailing line keeps growing as tokens arrive.
 */
function splitSentences(reasoning: string): string[] {
  return reasoning
    .split(/\n+/u)
    .flatMap((line) => line.split(/(?<=[.!?…])[ \t]+(?=\S)/u))
    .map((part) => part.trim())
    .filter(Boolean);
}

function formatElapsed(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}

/** Emphasises the leading verb of the summary ("Thought for 5s") when present. */
function SummaryLabel({
  summary,
  verb,
}: {
  summary: string;
  verb: string;
}): JSX.Element {
  const at = verb ? summary.indexOf(verb) : -1;
  if (at < 0) return <>{summary}</>;
  return (
    <>
      {summary.slice(0, at)}
      <span className={styles.verb}>{verb}</span>
      {summary.slice(at + verb.length)}
    </>
  );
}

export function ThinkingReasoning({
  content = "",
  streaming = false,
  startedAt,
  durationMs,
  className = "",
}: ThinkingReasoningProps): JSX.Element | null {
  const t = useT();
  const viewportRef = useRef<HTMLDivElement>(null);
  const streamStartRef = useRef<number | null>(null);

  // While thinking the reasoning is always open; once done it folds into the
  // summary and the user can toggle it back open.
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(!streaming);
  const [elapsedMs, setElapsedMs] = useState<number | undefined>(undefined);
  // Which soft fades the capped viewport currently needs.
  const [fade, setFade] = useState({ top: false, bottom: false });

  const reasoning = useMemo(() => cleanReasoning(content), [content]);
  const sentences = useMemo(() => splitSentences(reasoning), [reasoning]);

  const syncFades = useCallback((): void => {
    const el = viewportRef.current;
    if (!el) return;
    setFade({
      top: el.scrollTop > 1,
      bottom: el.scrollTop + el.clientHeight < el.scrollHeight - 1,
    });
  }, []);

  // Follow the newest line while thinking, then keep the fades in sync.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    if (streaming) el.scrollTop = el.scrollHeight;
    syncFades();
  }, [streaming, open, reasoning, sentences.length, syncFades]);

  // A finished thought waits one beat, then folds itself away.
  useEffect(() => {
    if (streaming) {
      if (streamStartRef.current === null) streamStartRef.current = Date.now();
      setDone(false);
      setOpen(false);
      return;
    }
    if (prefersReducedMotion()) {
      setDone(true);
      return;
    }
    const timer = setTimeout(() => setDone(true), COLLAPSE_BEAT);
    return () => clearTimeout(timer);
  }, [streaming]);

  // Freeze the elapsed time the moment the model stops thinking.
  useEffect(() => {
    if (streaming) {
      setElapsedMs(undefined);
      return;
    }
    const observed = streamStartRef.current;
    setElapsedMs(
      observed !== null
        ? Math.max(0, Date.now() - observed)
        : (durationMs ?? (startedAt ? Math.max(0, Date.now() - startedAt) : 1000)),
    );
  }, [streaming, durationMs, startedAt]);

  if (!streaming && !reasoning) return null;

  const expanded = done ? open : true;
  // Until the first reasoning token lands, say so instead of showing a gap.
  const pending = sentences.length === 0;
  const lines = pending ? [t("thinking.preparing")] : sentences;
  const mask =
    fade.top || fade.bottom
      ? `linear-gradient(to bottom, transparent 0, #000 ${fade.top ? FADE : 0}px, #000 calc(100% - ${fade.bottom ? FADE : 0}px), transparent 100%)`
      : "none";

  const toggle = (): void => {
    const next = !open;
    if (next && viewportRef.current) viewportRef.current.scrollTop = 0;
    setOpen(next);
  };

  const verb = t("thinking.verb");
  const summary = t("thinking.elapsed", {
    verb,
    time: formatElapsed(elapsedMs ?? durationMs ?? 1000),
  });
  const rootClassName = [styles.root, className].filter(Boolean).join(" ");
  const headerClassName = [
    styles.header,
    done && styles.clickable,
    expanded && styles.expanded,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={rootClassName}>
      <button
        type="button"
        className={headerClassName}
        aria-expanded={expanded}
        aria-label={t("thinking.process")}
        onClick={done ? toggle : undefined}
      >
        {done ? (
          <span className={styles.label}>
            <SummaryLabel summary={summary} verb={verb} />
          </span>
        ) : (
          <span className={`${styles.label} ${styles.shimmer}`}>
            {t("chat.thinking")}
          </span>
        )}
        {done && (
          <ChevronDown className={styles.chevron} size={13} aria-hidden="true" />
        )}
      </button>

      <div
        className={`${styles.collapsible}${expanded ? "" : ` ${styles.collapsed}`}`}
        aria-hidden={!expanded}
      >
        <div className={styles.inner}>
          <div
            ref={viewportRef}
            className={styles.viewport}
            style={{ WebkitMaskImage: mask, maskImage: mask }}
            role={streaming ? "log" : undefined}
            aria-live={streaming ? "polite" : undefined}
            onScroll={syncFades}
          >
            <div className={styles.stream}>
              {lines.map((line, index) => (
                <p
                  className={`${styles.sentence}${pending ? ` ${styles.pending}` : ""}`}
                  key={index}
                >
                  {line}
                </p>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ThinkingReasoning;
