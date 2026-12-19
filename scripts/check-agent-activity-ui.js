const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");

const messageItem = read("src/renderer/src/components/chat/MessageItem.tsx");
const chatPanel = read("src/renderer/src/components/chat/ChatPanel.tsx");
const chatCss = read("src/renderer/src/components/chat/ChatPanel.css");
const markdown = read("src/renderer/src/components/chat/Markdown.tsx");
const thinking = read("src/renderer/src/components/ui/thinking-reasoning.tsx");
const thinkingCss = read("src/renderer/src/components/ui/thinking-reasoning.css");
const taskList = read("src/renderer/src/components/ui/task-list.tsx");
const taskListCss = read("src/renderer/src/components/ui/task-list.css");
const toolGroup = read("src/renderer/src/components/ui/tool-group.tsx");
const toolGroupCss = read("src/renderer/src/components/ui/tool-group.css");
const textEffect = read("src/renderer/src/components/ui/text-effect.tsx");
const textEffectCss = read("src/renderer/src/components/ui/text-effect.css");
const persistence = read("src/renderer/src/state/persistence.ts");
const reducer = read("src/renderer/src/state/appReducer.ts");
const context = read("src/renderer/src/state/AppContext.tsx");
const newSession = read("src/renderer/src/components/center/NewSession.tsx");
const newSessionCss = read("src/renderer/src/components/center/NewSession.css");
const agentMain = read("src/main/agent.ts");
const agentTools = read("src/main/agentTools.ts");
const agentService = read("src/renderer/src/services/agentService.ts");
const preload = read("src/preload/index.ts");

assert.match(
  messageItem,
  /import ThinkingReasoning from "\.\.\/ui\/thinking-reasoning"/,
);
assert.match(messageItem, /import TaskList from "\.\.\/ui\/task-list"/);
assert.match(messageItem, /import \{ ToolGroup \} from "\.\.\/ui\/tool-group"/);
assert.doesNotMatch(messageItem, /ToolActivityIcon|tool-activity-icon/);
assert.match(messageItem, /showThinking && \(/);
assert.match(messageItem, /<ThinkingReasoning/);
assert.match(messageItem, /message\.reasoning_content \?\? message\.reasoningContent/);
assert.match(
  messageItem,
  /Boolean\(message\.streaming\)[\s\S]{0,120}!hasTools/,
);
assert.match(messageItem, /const ToolActivityGroup/);
assert.match(messageItem, /shimmerLabel=\{withEllipsis\(activeLabel\)\}/);
assert.match(messageItem, /taskSummary\(visibleTools/);
assert.match(messageItem, /function isCoordinationTool/);
assert.match(messageItem, /tool\.name === "update_plan"/);
assert.match(messageItem, /<TaskList items=\{message\.planItems\}/);
assert.doesNotMatch(messageItem, /publicProgress/);
assert.doesNotMatch(messageItem, /function ToolGlyph/);
assert.doesNotMatch(messageItem, /task-group__node/);
assert.doesNotMatch(messageItem, /task-group__spinner/);
assert.match(messageItem, /tool\.command \|\| meta\?\.diff/);
assert.match(messageItem, /aria-expanded=\{expandable \? open : undefined\}/);
assert.match(messageItem, /<CommandCard command=\{tool\.command\} \/>/);
assert.match(messageItem, /const activityTools = tools\.filter/);
assert.doesNotMatch(
  messageItem.replace(/<div className="messageActions">[\s\S]*?<\/div>/, ""),
  /CheckIcon|Loader2|<Copy\b|<Terminal\b|cmd-card__prompt-icon/,
);

assert.match(messageItem, /className="messageActions">[\s\S]*?<Copy\b[\s\S]*?<Pencil\b/);
assert.doesNotMatch(chatPanel, /LoadingState/);
assert.match(chatCss, /\.tool__details/);
assert.match(chatCss, /\.tool--open \.tool__details/);
assert.match(chatCss, /\.chat__scroll::\-webkit-scrollbar/);
assert.match(chatCss, /scrollbar-width: none/);
assert.doesNotMatch(chatCss, /\.tool__spin|cmd-card__prompt-icon/);
assert.match(chatCss, /\.message__text--streaming/);
assert.match(
  chatCss,
  /var\(--color-text\) 72%[\s\S]{0,80}var\(--color-text-secondary\)/,
);

assert.match(markdown, /import \{ TextEffect \} from "\.\.\/ui\/text-effect"/);
assert.match(
  markdown,
  /<TextEffect[\s\S]{0,180}per="char"[\s\S]{0,180}durationMs=\{80\}/,
);
assert.match(markdown, /function useSmoothMarkdownText/);
assert.match(markdown, /window\.requestAnimationFrame\(tick\)/);
assert.match(
  markdown,
  /const richRendering = displayText\.length <= MAX_RICH_MARKDOWN_CHARS/,
);
assert.doesNotMatch(markdown, /const richRendering = !streaming/);
assert.match(markdown, /className=\{`md\$\{typing \? " md--typing"/);
assert.match(context, /totalChars < 8_000\) return 32/);
assert.match(context, /totalChars < 300_000\) return 52/);
assert.match(chatPanel, /new ResizeObserver/);
assert.match(chatPanel, /ref=\{messagesRef\}/);
assert.match(chatCss, /\.md--typing \.md__table/);

assert.match(thinking, /export function ThinkingReasoning/);
assert.match(thinking, /content\?: string/);
assert.match(thinking, /streaming\?: boolean/);
assert.match(thinking, /role=\{streaming \? "log" : undefined\}/);
assert.match(thinking, /aria-live=\{streaming \? "polite" : undefined\}/);
assert.match(thinking, /t\("chat\.thinking"\)/);
assert.match(thinking, /t\("thinking\.elapsed"/);
assert.match(thinking, /startedAt\?: number/);
assert.doesNotMatch(
  thinking,
  /const SENTENCES|HextaAI|lucide-react|@radix-ui/,
);
assert.match(thinkingCss, /animation: tr-shine 2s/);
assert.match(thinkingCss, /max-height: 180px/);
assert.match(thinkingCss, /scrollbar-width: none/);
assert.match(thinkingCss, /\.trr-collapsible\.trr-collapsed/);
assert.match(thinkingCss, /border-radius: var\(--radius-sm\)/);
assert.match(thinkingCss, /@media \(prefers-reduced-motion: reduce\)/);

assert.match(taskList, /items: AgentPlanItem\[\]/);
assert.match(taskList, /<RollingCount value=\{String\(inProgress\)\} \/>/);
assert.match(taskList, /<RollingCount value=\{String\(pending\)\} \/>/);
assert.match(taskList, /className="task-list__summary"/);
assert.match(taskList, /item\.status === "in_progress"/);
assert.match(taskList, /<RollDigit char=\{char\} key=\{index\} \/>/);
assert.match(taskList, /CheckCircle2/);
assert.match(taskList, /ListChecks/);
assert.doesNotMatch(taskList, /const LABELS|START_DELAY|STEP_MS|setCurrent/);
assert.match(taskListCss, /\.task-list__collapsible--collapsed/);
assert.match(taskListCss, /--task-list-progress/);
assert.match(taskListCss, /animation: task-list-shimmer 2s/);
assert.match(taskListCss, /border: 1px solid var\(--color-border-strong\)/);
assert.match(taskListCss, /animation: task-list-ring-spin 900ms/);
assert.match(taskListCss, /@media \(prefers-reduced-motion: reduce\)/);

assert.match(preload, /onReasoning:[\s\S]{0,260}agent:reasoning/);
assert.match(agentService, /onReasoning: \(text: string\) => void/);
assert.match(agentService, /window\.api\.agent\.onReasoning/);
assert.match(context, /type: "APPEND_REASONING"/);
assert.match(reducer, /case "APPEND_REASONING"/);
assert.match(context, /tool\.name === "update_plan"/);
assert.match(context, /type: "UPDATE_TASK_PLAN"/);
assert.match(reducer, /case "UPDATE_TASK_PLAN"/);
assert.match(agentTools, /name: "update_plan"/);
assert.match(agentTools, /exactly one plan item in_progress/);
assert.match(agentMain, /## Adaptive execution plans \(complex tasks only\)/);
assert.match(agentMain, /Do not stop, ask for encouragement/);
assert.match(
  agentMain,
  /reasoningContent \+= reasoningChunk;[\s\S]{0,100}agent:reasoning/,
);
assert.match(agentMain, /p\.thought === true[\s\S]{0,180}agent:reasoning/);
assert.doesNotMatch(agentMain, /agent:thought/);
assert.match(
  agentMain,
  /content\.slice\(start \+ 10(?:, end)?\)[\s\S]{0,220}agent:reasoning/,
);

assert.match(toolGroup, /export const ToolGroup/);
assert.match(toolGroup, /visibleCount/);
assert.match(toolGroup, /listRef/);
assert.match(toolGroup, /450/);
assert.match(toolGroup, /maxVisibleTools = 5/);
assert.match(toolGroup, /task-group__action--active/);
assert.doesNotMatch(toolGroup, /<svg|lucide|IconChevron|CATEGORY_ICONS/);
assert.match(toolGroupCss, /animation: tool-group-shimmer 2s/);
assert.match(toolGroupCss, /\.task-group--running \.tool__verb/);
assert.match(toolGroupCss, /var\(--color-text-secondary\) 88%/);
assert.match(toolGroupCss, /var\(--color-text-secondary\) 50%/);
assert.match(toolGroupCss, /\.task-group__mask/);
assert.match(
  toolGroupCss,
  /\.task-group__list-shell[\s\S]{0,140}border-radius: var\(--radius-sm\)/,
);
assert.match(
  toolGroupCss,
  /\.task-group__body--scroll[\s\S]{0,220}scrollbar-width: none/,
);
assert.match(
  toolGroupCss,
  /\.task-group__body--scroll::\-webkit-scrollbar[\s\S]{0,100}display: none/,
);
assert.doesNotMatch(toolGroupCss, /scrollbar-width: thin/);
assert.match(toolGroupCss, /@media \(prefers-reduced-motion: reduce\)/);
assert.doesNotMatch(toolGroupCss, /url\(|content:\s*["'][^"']/);

assert.match(textEffect, /export const TextEffect/);
assert.match(textEffect, /previousTextRef/);
assert.match(textEffect, /children\.startsWith\(previousText\)/);
assert.match(textEffect, /speedMs = 1/);
assert.match(textEffect, /durationMs = 55/);
assert.doesNotMatch(textEffect, /framer-motion|AnimatePresence|motion\./);
assert.match(
  textEffectCss,
  /animation-duration: var\(--text-effect-duration, 55ms\)/,
);
assert.match(textEffectCss, /@media \(prefers-reduced-motion: reduce\)/);
assert.match(thinkingCss, /var\(--color-text-secondary\) 50%/);
assert.doesNotMatch(toolGroupCss, /lucide|@font-face|url\(/);
assert.match(toolGroupCss, /\.task-group__action::before/);
assert.match(toolGroupCss, /\.task-group__action::after/);
assert.match(toolGroupCss, /\.task-group__action:first-child::after/);
assert.match(toolGroupCss, /\.task-group__action:last-child::after/);
assert.match(toolGroupCss, /--task-timeline-axis: -13px/);
assert.match(
  toolGroupCss,
  /\.task-group__action::before[\s\S]{0,180}top: 12px[\s\S]{0,100}left: calc\(var\(--task-timeline-axis\) - 2px\)/,
);
assert.match(
  toolGroupCss,
  /\.task-group__action::after[\s\S]{0,180}left: var\(--task-timeline-axis\)/,
);
assert.match(chatCss, /\.tool__file[\s\S]{0,180}flex: 0 1 auto/);
assert.match(chatCss, /\.tool__name[\s\S]{0,100}flex: 0 1 auto/);
assert.match(chatCss, /\.tool__verb[\s\S]{0,240}font-weight: 400/);
assert.match(chatCss, /\.tool__counts[\s\S]{0,240}font-weight: 500/);
assert.match(toolGroupCss, /\.task-group__title[\s\S]{0,160}font-weight: 500/);
assert.match(
  reducer,
  /input: \{ \.\.\.runningTool\.input, \.\.\.action\.tool\.input \}/,
);
assert.equal(
  fs.existsSync(
    path.join(root, "src/renderer/src/components/ui/tool-activity-icon.tsx"),
  ),
  false,
);
assert.match(persistence, /compactToolInputForLocalStorage/);
assert.match(
  persistence,
  /input: compactToolInputForLocalStorage\(tool\.input\)/,
);

assert.match(context, /tool\.name === "report_progress"/);
assert.match(context, /type: "APPEND_PUBLIC_PROGRESS"/);
assert.match(reducer, /case "APPEND_PUBLIC_PROGRESS"/);
assert.match(reducer, /progressContent: next\.slice\(-12_000\)/);
assert.doesNotMatch(
  reducer,
  /APPEND_PUBLIC_PROGRESS[\s\S]{0,1200}reasoning_content: undefined/,
);

assert.match(
  newSession,
  /className=\{`ns__change-file\$\{agentWindow \? "" : " ns__change-file--interactive"\}`\}/,
);
assert.match(newSession, /role=\{agentWindow \? undefined : "button"\}/);
assert.match(newSession, /tabIndex=\{agentWindow \? undefined : 0\}/);
assert.match(
  newSession,
  /onClick=\{[\s\S]{0,100}agentWindow[\s\S]{0,60}\? undefined[\s\S]{0,120}emitAppEvent\("editor:open"/,
);
assert.doesNotMatch(newSession, /window\.api(?:\.|\?\.)editor(?:\.|\?\.)open/);
assert.match(newSessionCss, /\.ns__change-file \{[\s\S]{0,100}cursor: default/);
assert.match(
  newSessionCss,
  /\.ns__change-file--interactive \{[\s\S]{0,60}cursor: pointer/,
);

console.log("Agent activity UI audit passed.");
