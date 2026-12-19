import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Copy, Check, Info, AlertTriangle, Lightbulb } from "../icons/lucide";
import { copyText } from "../../lib/clipboard";
import { highlightCode } from "../../lib/highlight";
import { runCommandWatched } from "../../lib/runCommand";
import { useT } from "../../i18n";
import { MathFormula } from "./MathFormula";
import { TextEffect } from "../ui/text-effect";
import "./Markdown.css";

type ListItem = { text: string; checked?: boolean };

type Block =
  | { type: "code"; lang: string; code: string }
  | { type: "command"; command: string }
  | { type: "heading"; level: number; text: string }
  | { type: "ul"; items: ListItem[] }
  | { type: "ol"; items: string[] }
  | { type: "quote"; lines: string[]; kind?: string }
  | {
      type: "table";
      headers: string[];
      rows: string[][];
      alignments: Array<"left" | "center" | "right">;
    }
  | { type: "math"; formula: string }
  | { type: "hr" }
  | { type: "p"; text: string };

const MAX_RICH_MARKDOWN_CHARS = 200_000;
const MAX_HIGHLIGHTED_CODE_CHARS = 30_000;
const MAX_RENDERED_TABLE_ROWS = 150;
const MAX_RENDERED_TABLE_COLUMNS = 20;

const SHELL_LANGS = new Set([
  "bash",
  "sh",
  "shell",
  "zsh",
  "fish",
  "powershell",
  "ps1",
  "cmd",
  "bat",
  "batch",
  "terminal",
  "console",
]);

function looksLikeShellCommand(text: string): boolean {
  const value = text.trim();
  if (!value || value.includes("\n") || value.length > 500) return false;
  return /^(?:\.\\|\.\/|source\s+|\$env:[A-Za-z_][\w]*\s*=|set\s+[A-Za-z_][\w]*=|export\s+[A-Za-z_][\w]*=|(?:npm|pnpm|yarn|bun|npx|pip|pip3|python|python3|py|node|deno|git|docker|docker-compose|cargo|rustc|go|dotnet|java|javac|mvn|gradle|gradlew|pytest|uv|poetry|composer|php|ruby|bundle|gem|make|cmake|ctest|curl|wget|ssh|scp|cd|mkdir|rmdir|rm|cp|mv|chmod|chown|winget|choco|brew|apt|apt-get|dnf|yum|pacman)\b)/i.test(
    value,
  );
}

function parseTableCells(row: string): string[] {
  const cells: string[] = [];
  let value = "";
  let escaped = false;
  const clean = row.trim().replace(/^\|/, "").replace(/\|$/, "");
  for (const char of clean) {
    if (escaped) {
      value += char === "|" ? "|" : `\\${char}`;
      escaped = false;
    } else if (char === "\\") escaped = true;
    else if (char === "|") {
      cells.push(value.trim());
      value = "";
    } else value += char;
  }
  if (escaped) value += "\\";
  cells.push(value.trim());
  return cells;
}

function tableAlignment(cell: string): "left" | "center" | "right" {
  const value = cell.trim();
  if (value.startsWith(":") && value.endsWith(":")) return "center";
  if (value.endsWith(":")) return "right";
  return "left";
}

function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    const fence = line.match(/^(\s*)```(.*)$/);
    if (fence) {
      const indent = fence[1].length;
      const lang = fence[2].trim().replace(/`+$/, "").trim();
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        code.push(lines[i].slice(indent));
        i++;
      }
      i++;
      const value = code.join("\n");
      blocks.push(
        SHELL_LANGS.has(lang.toLowerCase())
          ? { type: "command", command: value }
          : { type: "code", lang, code: value },
      );
      continue;
    }

    if (/^\s*\$\$/.test(line) || /^\s*\\\[/.test(line)) {
      const dollar = /^\s*\$\$/.test(line);
      const close = dollar ? "$$" : "\\]";
      let first = line.replace(dollar ? /^\s*\$\$/ : /^\s*\\\[/, "");
      const formula: string[] = [];
      if (first.trim().endsWith(close)) {
        formula.push(first.trim().slice(0, -close.length));
        i += 1;
      } else {
        if (first) formula.push(first);
        i += 1;
        while (i < lines.length && !lines[i].trim().endsWith(close)) {
          formula.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) {
          formula.push(lines[i].trim().slice(0, -close.length));
          i += 1;
        }
      }
      blocks.push({ type: "math", formula: formula.join("\n").trim() });
      continue;
    }

    if (line.trim() === "") {
      i++;
      continue;
    }

    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1])
    ) {
      const headers = parseTableCells(line);
      const alignments = parseTableCells(lines[i + 1]).map(tableAlignment);
      i += 2;
      const rows: string[][] = [];
      while (
        i < lines.length &&
        lines[i].includes("|") &&
        lines[i].trim() !== ""
      ) {
        rows.push(parseTableCells(lines[i]));
        i++;
      }
      const width = Math.max(headers.length, ...rows.map((row) => row.length));
      while (headers.length < width) headers.push("");
      while (alignments.length < width) alignments.push("left");
      for (const row of rows) while (row.length < width) row.push("");
      blocks.push({ type: "table", headers, rows, alignments });
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      blocks.push({
        type: "heading",
        level: heading[1].length,
        text: heading[2],
      });
      i++;
      continue;
    }

    if (/^(---|\*\*\*|___)\s*$/.test(line)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: ListItem[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const raw = lines[i].replace(/^\s*[-*+]\s+/, "");
        const taskMatch = /^\[([ xX])\]\s+(.*)$/.exec(raw);
        if (taskMatch) {
          items.push({
            checked: taskMatch[1].toLowerCase() === "x",
            text: taskMatch[2],
          });
        } else {
          items.push({ text: raw });
        }
        i++;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ""));
        i++;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const qlines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        qlines.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      let kind: string | undefined;
      if (
        qlines.length > 0 &&
        /^\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\]/i.test(qlines[0])
      ) {
        const match = /^\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\]/i.exec(
          qlines[0],
        );
        if (match) {
          kind = match[1].toUpperCase();
          qlines.shift();
        }
      }
      blocks.push({ type: "quote", lines: qlines, kind });
      continue;
    }

    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^\s*```/.test(lines[i]) &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*(?:\$\$|\\\[)/.test(lines[i]) &&
      !/^(---|\*\*\*|___)\s*$/.test(lines[i]) &&
      !(
        lines[i].includes("|") &&
        i + 1 < lines.length &&
        /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1])
      )
    ) {
      para.push(lines[i]);
      i++;
    }
    const text = para.join("\n");
    blocks.push(
      para.length === 1 && looksLikeShellCommand(text)
        ? { type: "command", command: text.trim() }
        : { type: "p", text },
    );
  }

  return blocks;
}

const INLINE_REGEX =
  /((?<!\\)\$(?:\\.|[^$\n])+(?<!\\)\$)|(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\n]+\*)|(_[^_\n]+_)|(~~[^~]+~~)|(\[[^\]]+\]\([^)]+\))/g;

function renderInline(
  text: string,
  keyPrefix: string,
  _streaming = false,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  INLINE_REGEX.lastIndex = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;

  const renderText = (value: string, key: string): ReactNode =>
    _streaming && value ? (
      <TextEffect
        key={key}
        per="char"
        preset="fade"
        speedMs={1}
        durationMs={80}
      >
        {value}
      </TextEffect>
    ) : (
      value
    );

  while ((m = INLINE_REGEX.exec(text)) !== null) {
    if (m.index > last) {
      nodes.push(
        renderText(text.slice(last, m.index), `${keyPrefix}-text-${k++}`),
      );
    }
    const tok = m[0];
    const key = `${keyPrefix}-${k++}`;
    if (tok.startsWith("$") && tok.endsWith("$")) {
      nodes.push(<MathFormula key={key} source={tok.slice(1, -1)} inline />);
    } else if (tok.startsWith("`")) {
      nodes.push(
        <code key={key} className="md__code">
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith("**") || tok.startsWith("__")) {
      nodes.push(<strong key={key}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith("~~")) {
      nodes.push(<del key={key}>{tok.slice(2, -2)}</del>);
    } else if (tok.startsWith("[")) {
      const lm = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (lm) {
        nodes.push(
          <a
            key={key}
            href={lm[2]}
            target="_blank"
            rel="noreferrer noopener"
            onClick={(e) => {
              e.preventDefault();
              window.open(lm[2], "_blank");
            }}
          >
            {lm[1]}
          </a>,
        );
      } else {
        nodes.push(tok);
      }
    } else {
      nodes.push(<em key={key}>{tok.slice(1, -1)}</em>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) {
    nodes.push(renderText(text.slice(last), `${keyPrefix}-text-${k++}`));
  }
  return nodes;
}

const CommandBlock = memo(function CommandBlock({
  command,
}: {
  command: string;
}): JSX.Element {
  const t = useT();
  const [copied, setCopied] = useState(false);

  function copy(): void {
    copyText(command);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  function run(): void {
    runCommandWatched(command);
  }

  return (
    <div className="cmd-card">
      <div className="cmd-card__head">
        <span className="cmd-card__prompt-icon" aria-hidden="true">
          {">_"}
        </span>
        <span className="cmd-card__label">{t("tool.command_label")}</span>
        <div className="cmd-card__actions">
          <button
            type="button"
            className="cmd-card__btn"
            onClick={copy}
            aria-label={t("tool.copy")}
            data-tip={t("tool.copy")}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
          </button>
          <button
            type="button"
            className="cmd-card__btn cmd-card__btn--run"
            onClick={run}
            aria-label={t("tool.run")}
            data-tip={t("tool.run")}
          >
            <span>{t("tool.run")}</span>
          </button>
        </div>
      </div>
      <pre className="cmd-card__code">{command}</pre>
    </div>
  );
});

const CodeBlock = memo(function CodeBlock({
  lang,
  code,
}: {
  lang: string;
  code: string;
}): JSX.Element {
  const [copied, setCopied] = useState(false);

  function copy(): void {
    copyText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const highlighted = useMemo(
    () =>
      code.length > MAX_HIGHLIGHTED_CODE_CHARS ? code : highlightCode(code),
    [code],
  );

  return (
    <div className="md__code-block">
      <div className="md__code-head">
        <span className="md__code-lang">{lang || "code"}</span>
        <button
          type="button"
          className="md__code-copy"
          onClick={copy}
          aria-label="Copy"
          data-tip="Copy"
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
        </button>
      </div>
      <pre className="md__pre">
        <code>{highlighted}</code>
      </pre>
    </div>
  );
});

const TableBlock = memo(function TableBlock({
  headers,
  rows,
  alignments,
  streaming,
  index,
}: {
  headers: string[];
  rows: string[][];
  alignments: Array<"left" | "center" | "right">;
  streaming?: boolean;
  index: number;
}): JSX.Element {
  const [copied, setCopied] = useState(false);
  const visibleHeaders = headers.slice(0, MAX_RENDERED_TABLE_COLUMNS);
  const visibleRows = rows
    .slice(0, MAX_RENDERED_TABLE_ROWS)
    .map((row) => row.slice(0, MAX_RENDERED_TABLE_COLUMNS));
  const omittedRows = Math.max(0, rows.length - visibleRows.length);
  const omittedColumns = Math.max(0, headers.length - visibleHeaders.length);
  const copyTable = (): void => {
    const escape = (value: string): string =>
      /["\n,]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
    copyText(
      [headers, ...rows].map((row) => row.map(escape).join(",")).join("\n"),
    );
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="md__table-card">
      <div className="md__table-toolbar">
        <span>
          {rows.length} row{rows.length === 1 ? "" : "s"}
        </span>
        <button
          type="button"
          onClick={copyTable}
          aria-label="Copy table"
          data-tip="Copy table"
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
        </button>
      </div>
      <div className="md__table-wrap">
        <table className="md__table">
          <thead>
            <tr>
              {visibleHeaders.map((header, column) => (
                <th key={column} style={{ textAlign: alignments[column] }}>
                  {renderInline(header, `th${index}-${column}`, streaming)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, column) => (
                  <td key={column} style={{ textAlign: alignments[column] }}>
                    {renderInline(
                      cell,
                      `td${index}-${rowIndex}-${column}`,
                      streaming,
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(omittedRows > 0 || omittedColumns > 0) && (
        <div className="md__table-truncated">
          Showing {visibleRows.length} of {rows.length} rows
          {omittedColumns > 0
            ? ` and ${visibleHeaders.length} of ${headers.length} columns`
            : ""}
          . Copy still includes the complete table.
        </div>
      )}
    </div>
  );
});

const blockCache = new Map<string, Block[]>();
const MAX_BLOCK_CACHE_ENTRIES = 64;
const MAX_BLOCK_CACHE_CHARS = 1_500_000;
const MAX_CACHEABLE_MARKDOWN_CHARS = 120_000;
let blockCacheChars = 0;

function deleteOldestCacheEntry(): void {
  const firstKey = blockCache.keys().next().value as string | undefined;
  if (!firstKey) return;
  blockCache.delete(firstKey);
  blockCacheChars = Math.max(0, blockCacheChars - firstKey.length);
}

function setCacheEntry(key: string, val: Block[]): void {
  if (key.length > MAX_CACHEABLE_MARKDOWN_CHARS) return;
  const previous = blockCache.get(key);
  if (previous) {
    blockCache.delete(key);
    blockCacheChars -= key.length;
  }
  while (
    blockCache.size >= MAX_BLOCK_CACHE_ENTRIES ||
    blockCacheChars + key.length > MAX_BLOCK_CACHE_CHARS
  ) {
    if (blockCache.size === 0) break;
    deleteOldestCacheEntry();
  }
  blockCache.set(key, val);
  blockCacheChars += key.length;
}

function parseBlocksCached(src: string): Block[] {
  const cached = blockCache.get(src);
  if (cached) {
    blockCache.delete(src);
    blockCache.set(src, cached);
    return cached;
  }
  const blocks = parseBlocks(src);
  setCacheEntry(src, blocks);
  return blocks;
}

function advanceTextEnd(value: string, start: number, codePoints: number): number {
  let end = start;
  let remaining = codePoints;
  while (end < value.length && remaining > 0) {
    const point = value.codePointAt(end);
    end += point !== undefined && point > 0xffff ? 2 : 1;
    remaining -= 1;
  }
  return end;
}

function useSmoothMarkdownText(
  text: string,
  streaming = false,
): { displayText: string; typing: boolean } {
  const [displayText, setDisplayText] = useState(text);
  const displayRef = useRef(text);
  const targetRef = useRef(text);
  const streamingRef = useRef(streaming);
  const frameRef = useRef<number | null>(null);
  const lastFrameRef = useRef(0);
  const carryRef = useRef(0);
  const startRef = useRef<() => void>(() => undefined);
  const reducedMotionRef = useRef(
    typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );

  useEffect(() => {
    const tick = (now: number): void => {
      frameRef.current = null;
      const target = targetRef.current;
      const current = displayRef.current;
      if (!target.startsWith(current)) {
        displayRef.current = target;
        carryRef.current = 0;
        setDisplayText(target);
        return;
      }

      const backlog = target.length - current.length;
      if (backlog <= 0) {
        carryRef.current = 0;
        return;
      }

      const previous = lastFrameRef.current || now;
      const elapsed = Math.min(50, Math.max(1, now - previous));
      lastFrameRef.current = now;
      const minimumRate = streamingRef.current ? 120 : 240;
      const charsPerSecond = Math.min(
        1_200,
        Math.max(minimumRate, backlog * 5),
      );
      carryRef.current += (elapsed * charsPerSecond) / 1_000;
      const step = Math.min(
        backlog,
        Math.max(1, Math.floor(carryRef.current)),
      );
      carryRef.current = Math.max(0, carryRef.current - step);
      const end = advanceTextEnd(target, current.length, step);
      const next = target.slice(0, end);
      displayRef.current = next;
      setDisplayText(next);

      if (end < targetRef.current.length) {
        frameRef.current = window.requestAnimationFrame(tick);
      }
    };

    startRef.current = () => {
      if (frameRef.current !== null) return;
      lastFrameRef.current = performance.now();
      frameRef.current = window.requestAnimationFrame(tick);
    };

    return () => {
      startRef.current = () => undefined;
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    targetRef.current = text;
    streamingRef.current = streaming;
    const current = displayRef.current;
    if (!streaming || text.length>4000 || reducedMotionRef.current || !text.startsWith(current)) {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      carryRef.current = 0;
      displayRef.current = text;
      setDisplayText(text);
      return;
    }
    if (current.length < text.length) startRef.current();
  }, [streaming, text]);

  return {
    displayText,
    typing: Boolean(streaming || displayText.length < text.length),
  };
}

function MarkdownBase({
  text,
  streaming,
}: {
  text: string;
  streaming?: boolean;
}): JSX.Element {
  const { displayText, typing } = useSmoothMarkdownText(text, streaming);
  const richRendering = displayText.length <= MAX_RICH_MARKDOWN_CHARS;
  const blocks = useMemo(
    () => (richRendering ? parseBlocksCached(displayText) : null),
    [displayText, richRendering],
  );

  if (!blocks) {
    return (
      <div
        className={`md md--plain${typing ? " md--typing md--streaming-plain" : ""}`}
        aria-busy={typing}
      >
        {displayText}
      </div>
    );
  }

  return (
    <div className={`md${typing ? " md--typing" : ""}`} aria-busy={typing}>
      {blocks.map((b, i) => {
        switch (b.type) {
          case "command":
            return <CommandBlock key={i} command={b.command} />;
          case "code":
            return <CodeBlock key={i} lang={b.lang} code={b.code} />;
          case "table":
            return (
              <TableBlock
                key={i}
                headers={b.headers}
                rows={b.rows}
                alignments={b.alignments}
                streaming={typing}
                index={i}
              />
            );
          case "math":
            return <MathFormula key={i} source={b.formula} />;
          case "heading": {
            const Tag =
              `h${Math.min(b.level, 6)}` as keyof JSX.IntrinsicElements;
            return (
              <Tag key={i} className="md__h">
                {renderInline(b.text, `h${i}`, typing)}
              </Tag>
            );
          }
          case "ul":
            return (
              <ul key={i} className="md__ul">
                {b.items.map((it, j) => (
                  <li
                    key={j}
                    className={
                      it.checked !== undefined ? "md__li--task" : undefined
                    }
                  >
                    {it.checked !== undefined ? (
                      <label className="md__task-label">
                        <input
                          type="checkbox"
                          checked={it.checked}
                          readOnly
                          className="md__task-check"
                        />
                        <span
                          className={
                            it.checked ? "md__task-text--done" : undefined
                          }
                        >
                          {renderInline(it.text, `ul${i}-${j}`, typing)}
                        </span>
                      </label>
                    ) : (
                      renderInline(it.text, `ul${i}-${j}`, typing)
                    )}
                  </li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={i} className="md__ol">
                {b.items.map((it, j) => (
                  <li key={j}>{renderInline(it, `ol${i}-${j}`, typing)}</li>
                ))}
              </ol>
            );
          case "quote":
            return (
              <blockquote
                key={i}
                className={`md__quote${b.kind ? ` md__quote--${b.kind.toLowerCase()}` : ""}`}
              >
                {b.kind && (
                  <div className="md__callout-title">
                    {b.kind === "WARNING" || b.kind === "CAUTION" ? (
                      <AlertTriangle size={14} />
                    ) : b.kind === "TIP" ? (
                      <Lightbulb size={14} />
                    ) : (
                      <Info size={14} />
                    )}
                    <span>{b.kind}</span>
                  </div>
                )}
                {b.lines.map((l, j) => (
                  <p key={j}>{renderInline(l, `q${i}-${j}`, typing)}</p>
                ))}
              </blockquote>
            );
          case "hr":
            return <hr key={i} className="md__hr" />;
          case "p":
          default:
            return (
              <p key={i} className="md__p">
                {renderInline(b.text, `p${i}`, typing)}
              </p>
            );
        }
      })}
    </div>
  );
}

export const Markdown = memo(MarkdownBase);
