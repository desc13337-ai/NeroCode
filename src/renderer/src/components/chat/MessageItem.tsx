import {Signature} from "../../Profile"
import { useSyncExternalStore, memo, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Pencil, AlertCircle, Sparkles, Clock } from "../icons/lucide";
import type { ChatMessage, MessageSegment, ToolCall } from "../../domain/types";
import { translateForLanguage, useT } from "../../i18n";
import type { TKey } from "../../i18n/translations";
import { Markdown } from "./Markdown";
import { highlightLine } from "../../lib/highlight";
import { fileIcon } from "../files/iconMap";
import { runCommandWatched } from "../../lib/runCommand";
import { copyText } from "../../lib/clipboard";
import { on as onAppEvent } from "../../lib/appEvents";
import ThinkingReasoning from "../ui/thinking-reasoning";
import TaskList from "../ui/task-list";
import { ToolGroup } from "../ui/tool-group";

function isCoordinationTool(tool: ToolCall): boolean {
  return tool.name === "turn_boundary" || tool.name === "report_progress" || tool.name === "update_plan";
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  return `${m}m ${s}s`;
}

function renderUserContent(content: string): JSX.Element {
  const market = /^\/market:\s*([^\r\n]+)(?:\r?\n([\s\S]*))?$/i.exec(content);
  if (market) {
    return (
      <>
        <span className="message__slash">/market:</span>{" "}
        <span className="message__market-plugin">{market[1].trim()}</span>
        {market[2] ? (
          <>
            {"\n"}
            {highlightMentions(market[2])}
          </>
        ) : null}
      </>
    );
  }
  const slash =
    /^(\/[a-z0-9_.@-]+(?::[a-z0-9_.@-]+)*)(?=\s|$)([\s\S]*)?$/i.exec(content);
  if (slash) {
    const pluginCommand = slash[1].includes(":");
    return (
      <>
        <span
          className={`message__slash${pluginCommand ? " message__slash--plugin" : ""}`}
        >
          {slash[1]}
        </span>
        {slash[2] ? highlightMentions(slash[2]) : null}
      </>
    );
  }
  return <>{highlightMentions(content)}</>;
}

function highlightMentions(text: string): React.ReactNode[] {
  const re = /(^|\s)([\w./\\-]+\.[A-Za-z0-9]{1,8})(?=$|\s|[.,;:!?])/g;
  const parts: React.ReactNode[] = [];
  let last = 0;
  let key = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const start = m.index + m[1].length;
    if (start > last) parts.push(text.slice(last, start));
    parts.push(
      <span key={key++} className="message__mention">
        {m[2]}
      </span>,
    );
    last = start + m[2].length;
  }
  parts.push(text.slice(last));
  return parts;
}

const TOOL_ACTIVITY: Record<string, TKey> = {
  read_file: "activity.readFile",
  write_file: "activity.createFile",
  edit_file: "activity.fixFile",
  list_dir: "activity.exploreFolder",
  create_dir: "activity.createFolder",
  delete_path: "activity.remove",
  search: "activity.searchProject",
  get_file_outline: "activity.inspectStructure",
  find_symbol_definition: "activity.findDefinition",
  find_symbol_references: "activity.findUsages",
  codebase_map: "activity.mapProject",
  get_ast_tree: "activity.inspectStructure",
  get_symbol_scope: "activity.inspectStructure",
  lsp_diagnostics: "activity.checkDiagnostics",
  lsp_find_references: "activity.findUsages",
  lsp_goto_definition: "activity.findDefinition",
  run_command: "activity.checkTerminal",
  propose_command: "activity.prepareCommand",
  web_search: "activity.searchWeb",
  fetch_url: "activity.openPage",
  open_path: "activity.open",
  move_path: "activity.move",
  copy_path: "activity.copy",
  read_memory: "activity.recall",
  write_memory: "activity.remember",
  remember_file_context: "activity.remember",
  git_time_travel: "activity.checkGit",
  browser_open: "activity.openBrowser",
  browser_read: "activity.readPage",
  browser_screenshot: "activity.inspectScreen",
  computer_screenshot: "activity.inspectScreen",
  computer_list_windows: "activity.checkWindows",
  computer_focus_window: "activity.switchWindow",
  computer_click: "activity.click",
  computer_type: "activity.enterText",
  computer_keypress: "activity.pressKey",
  computer_scroll: "activity.scroll",
  computer_list_processes: "activity.checkProcesses",
  add_skill: "activity.addSkill",
  create_skill: "activity.createSkill",
  list_skills: "activity.checkSkills",
  add_mcp_server: "activity.addMcp",
  list_mcp_servers: "activity.checkMcp",
  list_ssh_hosts: "activity.checkServers",
  ssh_connect: "activity.connectServer",
  github_connect: "activity.connectGithub",
  github_status: "activity.checkGithub",
  github_commit: "activity.commit",
  load_skill: "activity.loadSkill",
  load_plugin_command: "activity.runPluginCommand",
  load_plugin_skill: "activity.loadPluginSkill",
  remove_skill: "activity.removeSkill",
  sync_skills: "activity.syncSkills",
  mcp_list_tools: "activity.inspectMcpTools",
  mcp_call_tool: "activity.callMcpTool",
  mcp_manage: "activity.manageMcp",
  github_manage: "activity.manageGithub",
  plugin_manage: "activity.inspectPlugins",
  plugin_store: "activity.browsePluginMarket",
  plugin_create: "activity.createPlugin",
  plugin_write_file: "activity.editPlugin",
  report_progress: "activity.thinking",
};

function toolAction(tool: ToolCall): string {
  const action = tool.input?.action;
  return typeof action === "string" ? action.trim().toLowerCase() : "";
}

 
function toolActivityKey(tool: ToolCall): TKey {
  const action = toolAction(tool);

  if (tool.name === "plugin_manage") {
    if (action === "enable") return "activity.enablePlugin";
    if (action === "disable") return "activity.disablePlugin";
    if (action === "uninstall") return "activity.removePlugin";
    return "activity.inspectPlugins";
  }
  if (tool.name === "plugin_store") {
    return action === "install"
      ? "activity.installPlugin"
      : "activity.browsePluginMarket";
  }
  if (tool.name === "github_manage") {
    if (action === "clone") return "activity.cloneRepository";
    if (action === "pull") return "activity.updateRepository";
    if (action === "checkout") return "activity.switchBranch";
    if (action === "create_issue") return "activity.createGithubIssue";
    if (action === "create_pr") return "activity.createPullRequest";
    return "activity.manageGithub";
  }
  if (tool.name === "mcp_manage") {
    return action === "list" ? "activity.checkMcp" : "activity.manageMcp";
  }

  const normalized = tool.name.toLowerCase();
  if (normalized.startsWith("market_") || normalized.includes("marketplace")) {
    return normalized.includes("install")
      ? "activity.installPlugin"
      : "activity.browsePluginMarket";
  }
  if (normalized.includes("plugin") && !TOOL_ACTIVITY[tool.name]) {
    return "activity.pluginAction";
  }
  return TOOL_ACTIVITY[tool.name] ?? "activity.working";
}

const MAX_RENDERED_TOOL_RESULT_CHARS = 120_000;
const MAX_RENDERED_DIFF_CHARS = 400_000;

function truncateForDisplay(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const marker = `\n\n[${text.length - limit} characters hidden for UI performance]\n\n`;
  const available = Math.max(0, limit - marker.length);
  const head = Math.ceil(available * 0.65);
  const tail = available - head;
  return `${text.slice(0, head)}${marker}${tail > 0 ? text.slice(-tail) : ""}`;
}

const FILE_TOOLS = new Set(["read_file", "write_file", "edit_file"]);

const TASK_SEARCH_TOOLS = new Set([
  "search",
  "web_search",
  "find_symbol_definition",
  "find_symbol_references",
  "lsp_find_references",
  "lsp_goto_definition",
]);
const TASK_COMMAND_TOOLS = new Set(["run_command", "propose_command"]);

type ActivityTranslate = (
  key: TKey,
  params?: Record<string, string | number>,
) => string;

function compactToolVerb(tool: ToolCall, tr: ActivityTranslate): string {
  const name =
    tool.name === "write_file" && tool.meta?.existed ? "edit_file" : tool.name;
  if (name === "read_file") return tr("task.row.read");
  if (name === "write_file") return tr("task.row.write");
  if (name === "edit_file") return tr("task.row.edit");
  if (name === "list_dir") return tr("task.row.list");
  if (name === "search") return tr("task.row.grep");
  if (name === "web_search") return tr("task.row.webSearch");
  if (TASK_COMMAND_TOOLS.has(name)) return tr("task.row.command");
  return tr(toolActivityKey({ ...tool, name }));
}

function countLabel(
  tr: ActivityTranslate,
  category: "file" | "search" | "command" | "action",
  count: number,
): string {
  return tr(`task.${category}.${count === 1 ? "one" : "many"}` as TKey, {
    n: count,
  });
}

function taskSummary(tools: ToolCall[], tr: ActivityTranslate): string {
  const uniqueFiles = new Set<string>();
  let searches = 0;
  let commands = 0;
  let actions = 0;

  tools.forEach((tool) => {
    if (FILE_TOOLS.has(tool.name)) {
      uniqueFiles.add(toolTarget(tool) || tool.id);
    } else if (TASK_SEARCH_TOOLS.has(tool.name)) {
      searches += 1;
    } else if (TASK_COMMAND_TOOLS.has(tool.name)) {
      commands += 1;
    } else {
      actions += 1;
    }
  });

  const parts = [
    uniqueFiles.size ? countLabel(tr, "file", uniqueFiles.size) : "",
    searches ? countLabel(tr, "search", searches) : "",
    commands ? countLabel(tr, "command", commands) : "",
    actions ? countLabel(tr, "action", actions) : "",
  ].filter(Boolean);
  return parts.join(", ");
}

function formatCompactDuration(milliseconds: number): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function useTaskDuration(
  startedAt: number,
  running: boolean,
  durationMs?: number,
): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running, startedAt]);
  return formatCompactDuration(durationMs ?? Math.max(0, now - startedAt));
}

function toolTarget(tool: ToolCall): string {
  const input = tool.input ?? {};
  const text = (...keys: string[]): string | null => {
    for (const key of keys) {
      const value = input[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return null;
  };
  const number = (key: string): string | null => {
    const value = input[key];
    return typeof value === "number" && Number.isFinite(value)
      ? String(value)
      : null;
  };
  const metaPath = tool.meta?.path?.trim() || null;
  const result = tool.result?.trim() ?? "";
  const retryPath =
    /^Retry:\s+(.+?)\s+(?:does not exist|was not found|could not complete|permission was denied)\b/i.exec(
      result,
    )?.[1];
  const changedPath = /^(?:Deleted|Created(?: directory)?)\s+(.+?)\.?$/i.exec(
    result,
  )?.[1];

  if (FILE_TOOLS.has(tool.name)) {
    return (
      metaPath ?? text("path", "file", "filePath") ?? retryPath?.trim() ?? ""
    );
  }
  if (tool.name === "search" || tool.name === "web_search") {
    return text("query", "pattern", "path", "url") ?? "";
  }
  if (
    tool.name === "find_symbol_definition" ||
    tool.name === "find_symbol_references" ||
    tool.name === "lsp_find_references" ||
    tool.name === "lsp_goto_definition"
  ) {
    return text("symbol", "query", "path") ?? "";
  }
  if (tool.name === "create_skill") return text("name") ?? "";
  if (tool.name === "add_skill") {
    return text("name", "url") ?? "";
  }
  if (tool.name === "add_mcp_server") {
    return text("name", "server", "url") ?? "";
  }
  if (
    tool.name === "load_skill" ||
    tool.name === "remove_skill" ||
    tool.name === "load_plugin_skill"
  ) {
    return text("name") ?? "";
  }
  if (tool.name === "load_plugin_command") return text("command") ?? "";
  if (tool.name === "list_skills") return text("repo") ?? "";
  if (tool.name === "plugin_create") return text("name") ?? "";
  if (tool.name === "plugin_manage") {
    return text("plugin", "action") ?? "";
  }
  if (tool.name === "plugin_store") {
    return text("plugin", "query", "action") ?? "";
  }
  if (tool.name === "plugin_write_file") {
    return [text("plugin"), text("path")].filter(Boolean).join(" · ");
  }
  if (tool.name === "mcp_list_tools" || tool.name === "mcp_call_tool") {
    return [text("server"), text("tool")].filter(Boolean).join(" / ");
  }
  if (tool.name === "mcp_manage") {
    return text("server", "action", "url") ?? "";
  }
  if (tool.name === "github_manage") {
    return text("repo", "path", "branch", "title", "action") ?? "";
  }
  if (tool.name.startsWith("market_")) {
    return text("plugin", "query", "action") ?? "";
  }
  if (tool.name === "git_time_travel") {
    return text("query", "path", "ref", "action") ?? "";
  }
  if (tool.name === "read_memory" || tool.name === "write_memory") {
    return ".crab/MEMORY.md";
  }
  if (tool.name === "computer_keypress") return text("keys") ?? "";
  if (tool.name === "computer_click") {
    return [number("x"), number("y")].filter(Boolean).join(", ");
  }
  if (tool.name === "computer_scroll") {
    return [text("direction"), number("amount")].filter(Boolean).join(" · ");
  }
  if (tool.name === "computer_focus_window") {
    return text("title", "window", "target") ?? "";
  }
  if (tool.name === "computer_list_processes") {
    return text("query", "name") ?? "";
  }
  if (tool.name === "ssh_connect") return text("target", "host") ?? "";

  const from = text("from", "source");
  const to = text("to", "destination");
  if (from && to) return `${from} → ${to}`;

  return (
    metaPath ??
    text(
      "path",
      "file",
      "filePath",
      "target",
      "query",
      "pattern",
      "symbol",
      "command",
      "url",
      "name",
      "repo",
      "branch",
      "plugin",
      "server",
      "tool",
      "action",
      "host",
    ) ??
    retryPath?.trim() ??
    changedPath?.trim() ??
    ""
  );
}

const ToolRow = memo(function ToolRow({
  tool,
}: {
  tool: ToolCall;
}): JSX.Element {
  const t = useT();
  const activityT = (key: TKey): string =>
    tool.activityLanguage
      ? translateForLanguage(tool.activityLanguage, key)
      : t(key);
  const [open, setOpen] = useState(false);

  const displayName =
    tool.name === "write_file" && tool.meta?.existed ? "edit_file" : tool.name;
  const recoverableRetry = tool.result?.startsWith("Retry:") ?? false;
  const verb = recoverableRetry
    ? activityT("activity.refreshingContext")
    : compactToolVerb({ ...tool, name: displayName }, activityT);
  const target = toolTarget(tool);
  const progressStep = displayName === "report_progress";
  const showVerb = !progressStep || !target;
  const meta = tool.meta;
  const isError = tool.result?.startsWith("Error:") ?? false;
  const expandable = Boolean(
    tool.command || meta?.diff || (tool.result && !recoverableRetry),
  );

  return (
    <div className={`tool${open ? " tool--open" : ""}`}>
      <button
        type="button"
        className="tool__head"
        onClick={() => expandable && setOpen((v) => !v)}
        aria-expanded={expandable ? open : undefined}
      >
        {showVerb && <span className="tool__verb">{verb}</span>}
        {(target || meta) && (
          <span className="tool__file" title={target || undefined}>
            {target && <span className="tool__name">{target}</span>}
            {meta && (
              <span
                className="tool__counts"
                aria-label={`${meta.added} added, ${meta.removed} removed`}
              >
                <span className="tool__added">+{meta.added}</span>
                <span className="tool__removed">−{meta.removed}</span>
              </span>
            )}
          </span>
        )}
        {isError ? (
          <span className="tool__status-text tool__status-text--error">
            {activityT("task.row.error")}
          </span>
        ) : null}
      </button>
      <div className="tool__details" aria-hidden={!open}>
        <div className="tool__details-inner">
          {tool.command ? (
            <CommandCard command={tool.command} />
          ) : meta?.diff ? (
            <DiffView diff={meta.diff} />
          ) : tool.result ? (
            <pre className="tool__result">
              {truncateForDisplay(tool.result, MAX_RENDERED_TOOL_RESULT_CHARS)}
            </pre>
          ) : null}
        </div>
      </div>
    </div>
  );
});

function withEllipsis(value: string): string {
  const label = value.trim();
  if (!label || /[…!?]$/.test(label)) return label;
  return `${label}…`;
}

const ToolActivityGroup = memo(function ToolActivityGroup({
  tools,
  startedAt,
  durationMs,
  streaming = false,
}: {
  tools: ToolCall[];
  startedAt: number;
  durationMs?: number;
  streaming?: boolean;
}): JSX.Element | null {
  const t = useT();
  const visibleTools = tools.filter((tool, index) => {
    if (tool.memoryHit || isCoordinationTool(tool)) return false;
    if (!tool.result?.startsWith("Retry:")) return true;
    const target = toolTarget(tool);
    const recoveredLater = tools
      .slice(index + 1)
      .some(
        (later) =>
          later.name === tool.name &&
          toolTarget(later) === target &&
          later.mutated,
      );
    return !recoveredLater;
  });
  const running =
    streaming || visibleTools.some((tool) => tool.status === "running");
  const hasError = visibleTools.some((tool) =>
    tool.result?.startsWith("Error:"),
  );
  const language = visibleTools.find(
    (tool) => tool.activityLanguage,
  )?.activityLanguage;
  const activityT: ActivityTranslate = (key, params) =>
    language ? translateForLanguage(language, key, params) : t(key, params);
  const elapsed = useTaskDuration(startedAt, running, durationMs);
  const activeTool =
    [...visibleTools].reverse().find((tool) => tool.status === "running") ??
    visibleTools.at(-1);
  const activeLabel = activeTool
    ? activityT(
        toolActivityKey(
          activeTool.name === "write_file" && activeTool.meta?.existed
            ? { ...activeTool, name: "edit_file" }
            : activeTool,
        ),
      )
    : activityT("task.working");

  if (!visibleTools.length) return null;

  return (
    <ToolGroup
      state={hasError ? "interrupted" : running ? "pending" : "completed"}
      items={visibleTools.map((tool) => ({
        id: tool.id,
        isError: tool.result?.startsWith("Error:"),
        content: <ToolRow tool={tool} />,
      }))}
      completeLabel={activityT("task.completed")}
      shimmerLabel={withEllipsis(activeLabel)}
      interruptedLabel={activityT("task.failed")}
      summary={taskSummary(visibleTools, activityT)}
      elapsedTime={elapsed}
      defaultOpen
      maxVisibleTools={5}
    />
  );
});

function cleanAssistantText(text: string): string {
  if (!text) return "";
  // The <thinking> prelude belongs to the reasoning panel. The main process
  // already routes it there, so this only strips remnants (including an
  // unterminated tag) that would otherwise leak into the answer.
  const lines = text
    .replace(/<thinking>[\s\S]*?<\/thinking>/giu, "")
    .replace(/<\/?thinking>/giu, "")
    .split("\n");
  const cleanedLines = lines.filter((line) => {
    const trimmed = line.trim();
    if (/^lbl:\s*/i.test(trimmed)) return false;
    if (/^(?:call:)?(?:report_progress|update_plan)\s*\(/i.test(trimmed))
      return false;
    return true;
  });
  return cleanedLines.join("\n").replace(/\n{3,}/g, "\n\n");
}

const TextSegment = memo(function TextSegment({
  text,
  streaming,
}: {
  text: string;
  streaming?: boolean;
}): JSX.Element {
  return (
    <div
      className={`message__text${streaming ? " message__text--streaming" : ""}`}
    >
      <Markdown text={text} streaming={streaming} />
    </div>
  );
});

const MessageSegments = memo(function MessageSegments({
  segments,
  streaming,
  startedAt,
  durationMs,
}: {
  segments: MessageSegment[];
  streaming?: boolean;
  startedAt: number;
  durationMs?: number;
}): JSX.Element {
  const result: JSX.Element[] = [];
  const lastTextIndex = segments.reduce(
    (last, segment, index) =>
      segment.kind === "text" && cleanAssistantText(segment.text).trim()
        ? index
        : last,
    -1,
  );
  let tools: ToolCall[] = [];
  const flush = (): void => {
    if (!tools.length) return;
    const activityTools = tools.filter(
      (tool) => !tool.memoryHit && !isCoordinationTool(tool),
    );
    if (activityTools.length)
      result.push(
        <ToolActivityGroup
          key={`task-${activityTools[0].id}`}
          tools={activityTools}
          startedAt={startedAt}
          durationMs={durationMs}
          streaming={streaming}
        />,
      );
    tools = [];
  };
  segments.forEach((segment, index) => {
    if (segment.kind === "tool") {
      tools.push(segment.tool);
      return;
    }
    flush();
    const text = cleanAssistantText(segment.text);
    if (text.trim())
      result.push(
        <TextSegment
          key={`text-${index}`}
          text={text}
          streaming={streaming && index === lastTextIndex}
        />,
      );
  });
  flush();
  return <>{result}</>;
});

const CommandCard = memo(function CommandCard({
  command,
}: {
  command: string;
}): JSX.Element {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const runIdRef = useRef<string | null>(null);
  const [execution, setExecution] = useState<{
    status: "idle" | "running" | "success" | "error" | "unknown" | "timeout";
    output: string;
    cwd: string | null;
    exitCode: number | null;
    startedAt: number | null;
  }>({
    status: "idle",
    output: "",
    cwd: null,
    exitCode: null,
    startedAt: null,
  });

  useEffect(() => {
    const offTrace = onAppEvent("terminal:trace", (trace) => {
      if (trace.runId !== runIdRef.current) return;
      setExecution({
        status: "running",
        output: trace.output,
        cwd: trace.cwd,
        exitCode: null,
        startedAt: trace.startedAt,
      });
    });
    const offResult = onAppEvent("terminal:result", (result) => {
      if (result.runId !== runIdRef.current) return;
      setExecution((current) => ({
        status: result.timedOut
          ? "timeout"
          : result.exitCode === null
            ? "unknown"
            : result.ok
              ? "success"
              : "error",
        output: result.output,
        cwd: result.cwd,
        exitCode: result.exitCode,
        startedAt: current.startedAt,
      }));
    });
    return () => {
      offTrace();
      offResult();
    };
  }, []);

  function copy(): void {
    copyText(command);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  function run(): void {
    const runId = runCommandWatched(command);
    runIdRef.current = runId;
    setExecution({
      status: "running",
      output: "Waiting for terminal output…",
      cwd: null,
      exitCode: null,
      startedAt: Date.now(),
    });
  }

  return (
    <div className="cmd-card">
      <div className="cmd-card__head">
        <span className="cmd-card__label">{t("tool.command_label")}</span>
        <div className="cmd-card__actions">
          <button
            type="button"
            className={`cmd-card__btn${copied ? " cmd-card__btn--copied" : ""}`}
            onClick={copy}
            aria-label={t("tool.copy")}
          >
            <span>{t("tool.copy")}</span>
          </button>
          <button
            type="button"
            className="cmd-card__btn cmd-card__btn--run"
            onClick={run}
            disabled={execution.status === "running"}
            aria-label={t("tool.run")}
            data-tip={t("tool.run")}
          >
            <span>
              {execution.status === "running"
                ? t("tool.running")
                : t("tool.run")}
            </span>
          </button>
        </div>
      </div>
      <pre className="cmd-card__code">{command}</pre>
      {execution.status !== "idle" && (
        <div className={`cmd-card__debug cmd-card__debug--${execution.status}`}>
          <div className="cmd-card__debug-head">
            <span className="cmd-card__debug-status">
              {execution.status === "running"
                ? "Following terminal output"
                : execution.status === "success"
                  ? "Completed successfully"
                  : execution.status === "error"
                    ? "Command failed"
                    : execution.status === "timeout"
                      ? "Tracking timed out — run again"
                      : "Completion status unknown"}
            </span>
            {execution.cwd && (
              <span className="cmd-card__debug-cwd">{execution.cwd}</span>
            )}
            {execution.status !== "running" && (
              <span className="cmd-card__debug-code">
                exit {execution.exitCode ?? "?"}
              </span>
            )}
          </div>
          <TerminalDebugOutput output={execution.output || "(no output)"} />
        </div>
      )}
    </div>
  );
});

const TerminalDebugOutput = memo(function TerminalDebugOutput({
  output,
}: {
  output: string;
}): JSX.Element {
  const lines = output.split("\n");
  const displayLines = lines.length > 300 ? lines.slice(-300) : lines;
  return (
    <div className="cmd-card__debug-output" role="log" aria-live="polite">
      {displayLines.map((line, index) => {
        const kind =
          /\b(error|failed|failure|fatal|exception|traceback|panic)\b/i.test(
            line,
          )
            ? "error"
            : /\b(warn(?:ing)?|deprecated|skipped)\b/i.test(line)
              ? "warning"
              : /\b(pass(?:ed)?|success|done|built|compiled|ok)\b/i.test(line)
                ? "success"
                : /^\s*(?:>|\$|PS\s|C:\\)/i.test(line)
                  ? "command"
                  : "normal";
        return (
          <div
            key={index}
            className={`cmd-card__debug-line cmd-card__debug-line--${kind}`}
          >
            {line || " "}
          </div>
        );
      })}
    </div>
  );
});

const DiffView = memo(function DiffView({
  diff,
}: {
  diff: string;
}): JSX.Element {
  const renderedLines = useMemo(() => {
    const visibleDiff = truncateForDisplay(diff, MAX_RENDERED_DIFF_CHARS);
    const allLines = visibleDiff.split("\n");
    const maxLines = 600;
    const edgeLines = Math.floor(maxLines / 2);
    const lines =
      allLines.length > maxLines
        ? [
            ...allLines.slice(0, edgeLines),
            ` ${allLines.length - maxLines} diff lines omitted for performance`,
            ...allLines.slice(-edgeLines),
          ]
        : allLines;
    let oldNo = 0;
    let newNo = 0;
    return lines.map((line, i) => {
      const kind = line[0] === "+" ? "add" : line[0] === "-" ? "del" : "ctx";
      let no = "";
      if (kind === "add") {
        newNo++;
        no = String(newNo);
      } else if (kind === "del") {
        oldNo++;
        no = String(oldNo);
      } else {
        oldNo++;
        newNo++;
        no = String(newNo);
      }
      return (
        <div key={i} className={`diff__line diff__line--${kind}`}>
          <span className="diff__lineno">{no}</span>
          <span className="diff__sign">
            {kind === "add" ? "+" : kind === "del" ? "−" : " "}
          </span>
          <span className="diff__text">
            {highlightLine(line.slice(1), `d${i}`)}
          </span>
        </div>
      );
    });
  }, [diff]);

  return <div className="diff">{renderedLines}</div>;
});

let collapseWork = true;
const subscribers = new Set<()=>void>();
function setCollapse(value:boolean){
  collapseWork=value;
  subscribers.forEach(notify=>notify());
}
window.api.settings.getGeneral().then(s=>setCollapse(s.collapseWork ?? true)).catch(()=>{});
window.addEventListener("nero:collapse",e=>setCollapse((e as CustomEvent<boolean>).detail));
function subscribeCollapse(notify:()=>void){
  subscribers.add(notify);
  return ()=>{subscribers.delete(notify)};
}

function MessageItemBase({ message, editing, onEdit, busy, onSubmit }: {
  message: ChatMessage;
  editing?: boolean;
  onEdit?: (id:string|null)=>void;
  busy?: boolean;
  onSubmit?: (text:string)=>void;
}): JSX.Element {
  const [draft,setDraft]=useState("");
  const [copied,setCopied]=useState(false);
  useEffect(()=>{
    if(!copied)return;
    const timer=setTimeout(()=>setCopied(false),1500);
    return ()=>clearTimeout(timer);
  },[copied]);
  const t = useT();
  const collapse = useSyncExternalStore(subscribeCollapse,()=>collapseWork);
  const isUser = message.role === "user";
  const hasTools =
    !isUser &&
    Boolean(
      message.toolCalls?.some(
        (tool) => !tool.memoryHit && !isCoordinationTool(tool),
      ) ||
      message.segments?.some(
        (segment) =>
          segment.kind === "tool" &&
          !segment.tool.memoryHit &&
          !isCoordinationTool(segment.tool),
      ),
    );
  const showMeta =
    !isUser &&
    !message.streaming &&
    !message.error &&
    (message.tokens !== undefined || message.durationMs !== undefined);
  const reasoning =
    message.reasoning_content ?? message.reasoningContent ?? "";
  const reasoningActive =
    !isUser &&
    !message.error &&
    Boolean(message.streaming) &&
    !hasTools &&
    !cleanAssistantText(message.content).trim();
  const showThinking =
    !isUser && !message.error && (Boolean(reasoning.trim()) || reasoningActive);

  const [expanded,setExpanded]=useState(false);
  const parts=message.segments ?? [];
  const last=parts.at(-1);
  const finished = !message.streaming && !message.error;
  const finalText = finished && last?.kind==="text" ? cleanAssistantText(last.text)
    : finished && !parts.length ? message.content : "";
  const history = finished && last?.kind==="text" ? parts.slice(0,-1) : parts;
  const fold = collapse && !isUser && Boolean(message.streaming || showThinking || hasTools ||
    history.some(part=>part.kind==="text") || message.planItems?.length);
  const activities = history.flatMap(part=>part.kind==="tool" ? [part.tool] : [])
    .filter(tool=>!tool.memoryHit && !isCoordinationTool(tool));
  const timeline: MessageSegment[] = parts.length ? history : [
    ...(!finished && message.content ? [{kind:"text" as const,text:message.content}] : []),
    ...(message.toolCalls ?? []).map(tool=>({kind:"tool" as const,tool})),
  ];
  const taskTools = parts.length ? activities : (message.toolCalls ?? []);
  const waiting = taskTools.some(tool=>tool.status==="confirm-pending");
  const work=<>
    {showThinking && (<ThinkingReasoning content={reasoning} streaming={reasoningActive} startedAt={message.createdAt} durationMs={message.durationMs}/>)}
    {!!message.planItems?.length && <TaskList items={message.planItems} streaming={message.streaming}/>}
  </>;
  return (
    <div className={`message message--${message.role}`}>
      {isUser ? (
        <div className={editing?"message__user editing":"message__user"}>
          {message.attachments && message.attachments.length > 0 && (
            <div className="message__images">
              {message.attachments.map((attachment) =>
                attachment.mimeType.startsWith("image/") &&
                attachment.dataUrl ? (
                  <img
                    key={attachment.id}
                    src={attachment.dataUrl}
                    alt={attachment.name}
                    className="message__image"
                  />
                ) : (
                  <div
                    key={attachment.id}
                    className="message__file"
                    data-tip={attachment.name}
                  >
                    <img src={fileIcon(attachment.name)} alt="" />
                    <span>{attachment.name}</span>
                  </div>
                ),
              )}
            </div>
          )}
          {editing ? <form className="messageEdit" onSubmit={e=>{
            e.preventDefault();
            if(draft.trim() && !busy)onSubmit?.(draft);
          }}>
            <textarea rows={1} autoFocus aria-label="Редактировать сообщение" value={draft}
              onFocus={e=>e.target.setSelectionRange(draft.length,draft.length)}
              onChange={e=>setDraft(e.target.value)}
              onKeyDown={e=>{
                e.stopPropagation();
                if(e.nativeEvent.isComposing)return;
                if(e.key==="Escape")onEdit?.(null);
                if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();e.currentTarget.form?.requestSubmit()}
              }}/>
            <small>Новый ответ заменит переписку после этого сообщения.</small>
            <div>
              <button type="button" onClick={()=>onEdit?.(null)}>Отмена</button>
              <button disabled={!draft.trim()||busy} type="submit">Отправить</button>
            </div>
          </form> : <>
            {message.content && <div className="message__user-bubble">
              {renderUserContent(message.content)}
            </div>}
            <div className="messageActions">
              <time title={new Date(message.createdAt).toLocaleString()}>
                {new Date(message.createdAt).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})}
              </time>
              <button type="button" title={copied?"Скопировано":"Скопировать сообщение"} aria-label="Скопировать сообщение"
                disabled={!message.content} onClick={()=>{copyText(message.content);setCopied(true)}}>
                {copied?<Check size={15}/>:<Copy size={15}/>}
              </button>
              <button type="button" aria-label="Редактировать сообщение" disabled={busy}
                title={busy?"Сначала остановите ответ":"Редактировать сообщение"}
                onClick={()=>{setDraft(message.content);onEdit?.(message.id)}}>
                <Pencil size={15}/>
              </button>
            </div>
          </>}
        </div>
      ) : (
        <div className="message__assistant"><Signature/>
          {fold ? <>
            <details onToggle={e=>setExpanded(e.currentTarget.open)} style={{marginBottom:10}}>
              <summary style={{cursor:"pointer",fontSize:13,opacity:0.78,padding:"5px 0"}}>
                {message.streaming ? "В работе…" : "Ход работы"}
                {taskTools.length>0 && " · "+taskTools.length}
                {waiting ? " · требуется подтверждение" : !message.streaming && message.planItems?.some(t=>t.status!=="completed") ? " · есть незавершённые задачи" : ""}
              </summary>
              {expanded && work}
              {expanded && timeline.map((part,i)=>part.kind==="text"
                ? <TextSegment key={i} text={cleanAssistantText(part.text)}/>
                : !part.tool.memoryHit && !isCoordinationTool(part.tool) &&
                  <ToolRow key={part.tool.id+"-"+i} tool={part.tool}/>)}
            </details>
            {message.error ? <div className="message__error" role="alert"><AlertCircle size={15}/><span>{message.error}</span></div>
              : finalText && <TextSegment text={finalText}/>}
          </> : <>
          {work}
          {message.error ? (
            <div className="message__error" role="alert">
              <AlertCircle size={15} />
              <span>{message.error}</span>
            </div>
          ) : message.segments && message.segments.length > 0 ? (
            <MessageSegments
              segments={message.segments}
              streaming={message.streaming}
              startedAt={message.createdAt}
              durationMs={message.durationMs}
            />
          ) : (
            <>
              {message.content && (
                <div
                  className={`message__text${message.streaming ? " message__text--reveal message__text--streaming" : ""}`}
                >
                  <Markdown
                    text={message.content}
                    streaming={message.streaming}
                  />
                </div>
              )}
              {hasTools && (
                <div className="message__tools">
                  <ToolActivityGroup
                    tools={message.toolCalls!.filter(
                      (tool) =>
                        !tool.memoryHit && !isCoordinationTool(tool),
                    )}
                    startedAt={message.createdAt}
                    durationMs={message.durationMs}
                    streaming={message.streaming}
                  />
                </div>
              )}
            </>
          )}

          </>}
          {showMeta && (
            <div className="message__meta" aria-hidden="true">
              {message.durationMs !== undefined && (
                <span className="message__meta-item">
                  <Clock size={11} />
                  {formatDuration(message.durationMs)}
                </span>
              )}
              {message.tokens !== undefined && (
                <span className="message__meta-item">
                  <Sparkles size={11} />
                  {t("chat.tokens", { n: message.tokens.toLocaleString() })}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export const MessageItem = memo(MessageItemBase);
