import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "./Tooltip.css";

interface TipState {
  label: string;
  shortcut?: string;
  top: number;
  left: number;
  below: boolean;
}

function parseTip(text: string): { label: string; shortcut?: string } {
  const match = text.match(
    /^(.*?)(?:\s*\(((?:Ctrl|⌘|Cmd|Alt|Option|Shift)[^)]+)\)|\s+((?:Ctrl|⌘|Cmd|Alt|Option|Shift)\+[^\s()]+))\s*$/i,
  );
  if (match) {
    const label = match[1].trim();
    const shortcut = (match[2] || match[3] || "").trim();
    if (label && shortcut) {
      return { label, shortcut };
    }
  }
  return { label: text };
}

export function TooltipLayer(): JSX.Element | null {
  const [tip, setTip] = useState<TipState | null>(null);
  const targetRef = useRef<HTMLElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const node = tooltipRef.current;
    if (!tip || !node) return;

    const edge = 6;
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = document.documentElement.clientHeight;
    const rect = node.getBoundingClientRect();
    let left = tip.left;
    let top = tip.top;

    if (rect.left < edge) left += edge - rect.left;
    if (rect.right > viewportWidth - edge) {
      left -= rect.right - (viewportWidth - edge);
    }
    if (rect.top < edge) top += edge - rect.top;
    if (rect.bottom > viewportHeight - edge) {
      top -= rect.bottom - (viewportHeight - edge);
    }

    const nextLeft = Math.round(left);
    const nextTop = Math.round(top);
    if (nextLeft === tip.left && nextTop === tip.top) return;

    setTip((current) =>
      current ? { ...current, left: nextLeft, top: nextTop } : current,
    );
  }, [tip]);

  useEffect(() => {
    const hide = (): void => {
      targetRef.current = null;
      setTip(null);
    };

    const show = (el: HTMLElement): void => {
      if (!el.isConnected) return;
      const text = el.getAttribute("data-tip");
      if (!text) return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      const below = r.top < 52;
      const { label, shortcut } = parseTip(text);
      setTip({
        label,
        shortcut,
        top: Math.round(below ? r.bottom + 5 : r.top - 5),
        left: Math.round(r.left + r.width / 2),
        below,
      });
    };

    const pick = (target: EventTarget | null): HTMLElement | null => {
      const node = target as HTMLElement | null;
      if (!node || typeof node.closest !== "function") return null;
      return node.closest("[data-tip]");
    };

    const onOver = (e: Event): void => {
      const el = pick(e.target);
      if (!el) return;
      if (el === targetRef.current) return;
      setTip(null);
      targetRef.current = el;
      show(el);
    };

    const onOut = (e: Event): void => {
      const el = pick(e.target);
      if (el && el === targetRef.current) hide();
    };

    document.addEventListener("mouseover", onOver, true);
    document.addEventListener("mouseout", onOut, true);
    document.addEventListener("focusin", onOver, true);
    document.addEventListener("focusout", onOut, true);
    document.addEventListener("mousedown", hide, true);
    document.addEventListener("keydown", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);

    return () => {
      document.removeEventListener("mouseover", onOver, true);
      document.removeEventListener("mouseout", onOut, true);
      document.removeEventListener("focusin", onOver, true);
      document.removeEventListener("focusout", onOut, true);
      document.removeEventListener("mousedown", hide, true);
      document.removeEventListener("keydown", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  if (!tip) return null;

  return (
    <div
      ref={tooltipRef}
      className={`tip${tip.below ? " tip--below" : ""}`}
      style={{ top: tip.top, left: tip.left }}
      role="tooltip"
    >
      <span className="tip__label">{tip.label}</span>
      {tip.shortcut && <span className="tip__shortcut">{tip.shortcut}</span>}
    </div>
  );
}
