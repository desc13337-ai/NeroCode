import {
  memo,
  useEffect,
  useRef,
  type CSSProperties,
  type ElementType,
} from "react";
import "./text-effect.css";

export type TextEffectPreset = "blur" | "shake" | "scale" | "fade" | "slide";
export type TextEffectUnit = "word" | "char" | "line";

export interface TextEffectProps {
  children: string;
  per?: TextEffectUnit;
  as?: "span" | "p" | "div";
  className?: string;
  preset?: TextEffectPreset;
  delayMs?: number;
  speedMs?: number;
  durationMs?: number;
  trigger?: boolean;
  onAnimationComplete?: () => void;
  segmentWrapperClassName?: string;
}

function splitSegments(value: string, per: TextEffectUnit): string[] {
  if (per === "word") return value.split(/(\s+)/);
  if (per === "line") return value.split(/(\n)/);
  return Array.from(value);
}

export const TextEffect = memo(function TextEffect({
  children,
  per = "char",
  as = "span",
  className = "",
  preset = "fade",
  delayMs = 0,
  speedMs = 1,
  durationMs = 55,
  trigger = true,
  onAnimationComplete,
  segmentWrapperClassName = "",
}: TextEffectProps): JSX.Element {
  const previousTextRef = useRef("");
  const previousText = previousTextRef.current;
  const prefixLength = children.startsWith(previousText)
    ? previousText.length
    : 0;
  const settledText = children.slice(0, prefixLength);
  const incomingText = children.slice(prefixLength);
  const incomingSegments = splitSegments(incomingText, per);
  const Tag = as as ElementType;

  useEffect(() => {
    previousTextRef.current = children;
  }, [children]);

  useEffect(() => {
    if (!trigger || !incomingSegments.length || !onAnimationComplete) return;
    const staggeredDelay =
      delayMs + Math.min(incomingSegments.length - 1, 16) * speedMs;
    const timer = window.setTimeout(
      onAnimationComplete,
      staggeredDelay + durationMs,
    );
    return () => window.clearTimeout(timer);
  }, [
    children,
    delayMs,
    durationMs,
    incomingSegments.length,
    onAnimationComplete,
    speedMs,
    trigger,
  ]);

  if (!trigger) {
    return <Tag className={className}>{children}</Tag>;
  }

  const rootClassName = ["text-effect", className].filter(Boolean).join(" ");

  return (
    <Tag className={rootClassName} aria-label={children}>
      {settledText && (
        <span className="text-effect__settled" aria-hidden="true">
          {settledText}
        </span>
      )}
      {incomingSegments.map((segment, index) => {
        const segmentClassName = [
          "text-effect__segment",
          `text-effect__segment--${preset}`,
          per === "line" && segment !== "\n" && "text-effect__segment--line",
          segmentWrapperClassName,
        ]
          .filter(Boolean)
          .join(" ");
        const style = {
          "--text-effect-delay": `${delayMs + Math.min(index, 16) * speedMs}ms`,
          "--text-effect-duration": `${durationMs}ms`,
        } as CSSProperties;

        return (
          <span
            key={`${prefixLength}-${index}-${segment}`}
            className={segmentClassName}
            style={style}
            aria-hidden="true"
          >
            {segment}
          </span>
        );
      })}
    </Tag>
  );
});
