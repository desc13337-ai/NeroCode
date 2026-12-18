const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "src/main/index.ts"), "utf8");
const titleBar = fs.readFileSync(
  path.join(root, "src/renderer/src/components/titlebar/TitleBar.tsx"),
  "utf8",
);
const welcome = fs.readFileSync(
  path.join(root, "src/renderer/src/components/welcome/Welcome.tsx"),
  "utf8",
);
const editorWindow = fs.readFileSync(
  path.join(root, "src/renderer/src/components/editor/EditorWindow.tsx"),
  "utf8",
);
const rendererMain = fs.readFileSync(
  path.join(root, "src/renderer/src/main.tsx"),
  "utf8",
);
const rendererHtml = fs.readFileSync(
  path.join(root, "src/renderer/index.html"),
  "utf8",
);
const globalCss = fs.readFileSync(
  path.join(root, "src/renderer/src/theme/global.css"),
  "utf8",
);

function section(start, end) {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `Missing lifecycle section: ${start}`);
  assert.notEqual(endIndex, -1, `Missing lifecycle boundary: ${end}`);
  return source.slice(startIndex, endIndex);
}

const openAgent = section(
  "  function openAgentWindow(): boolean {",
  "  win.webContents.session.setPermissionRequestHandler(",
);
const agentClosed = section(
  '    agentWindow.on("closed", () => {',
  '    agentWindow.on("maximize", () =>',
);
const returnToIde = section(
  '  handleIpc("app:return-to-ide",',
  '  handleIpc("project:reveal",',
);
const ideClose = section(
  '  win.on("close", (event) => {',
  '  win.webContents.on(',
);

assert.doesNotMatch(openAgent, /mainWindow\.hide\(\)/);
assert.doesNotMatch(agentClosed, /mainWindow\.(?:show|focus)\(\)/);
assert.match(agentClosed, /hiddenInitialIde\.close\(\)/);
assert.match(agentClosed, /viewStore\.set\("lastViewMode", "ide"\)/);
assert.doesNotMatch(returnToIde, /agentWindow\.hide\(\)/);
assert.match(returnToIde, /mainWindowHiddenForInitialAgent = false/);
assert.match(returnToIde, /mainWindowHiddenByUser = false/);
assert.match(returnToIde, /mainWindow\.show\(\)/);
assert.match(returnToIde, /mainWindow\.focus\(\)/);
assert.match(ideClose, /agentWindow && !agentWindow\.isDestroyed\(\)/);
assert.match(ideClose, /event\.preventDefault\(\)/);
assert.match(ideClose, /mainWindowHiddenByUser = true/);
assert.match(ideClose, /win\.hide\(\)/);
assert.match(agentClosed, /if \(mainWindowHiddenByUser\)/);
assert.match(agentClosed, /hiddenUserIde\.close\(\)/);
assert.match(
  source,
  /mainWindowHiddenForInitialAgent = true;\s+win\.hide\(\);\s+openAgentWindow\(\);/,
);

const closeIcon = titleBar.slice(
  titleBar.indexOf("export function WinCloseIcon"),
  titleBar.indexOf("function TitleBarBase"),
);
assert.match(closeIcon, /d="M 1 1 L 9 9 M 9 1 L 1 9"/);
assert.match(closeIcon, /strokeLinecap="square"/);
assert.doesNotMatch(closeIcon, /shapeRendering="crispEdges"/);
assert.match(
  titleBar,
  /titlebar__control titlebar__control--danger[\s\S]{0,280}<WinCloseIcon \/>/,
);
assert.match(
  welcome,
  /welcome__win-btn welcome__win-btn--close[\s\S]{0,280}<WinCloseIcon \/>/,
);
assert.match(
  editorWindow,
  /edw__win-btn edw__win-btn--close[\s\S]{0,280}<WinCloseIcon \/>/,
);

assert.match(rendererHtml, /id="crabcode-boot"/);
assert.match(rendererHtml, /role="status"/);
assert.match(rendererHtml, /@keyframes crabcode-boot-progress/);
assert.doesNotMatch(rendererHtml, /rel="prefetch"|rel="preconnect"/);
assert.doesNotMatch(globalCss, /@import\s+url\(/);
assert.match(rendererMain, /function RendererReady/);
assert.match(rendererMain, /document\.getElementById\("crabcode-boot"\)/);
assert.match(rendererMain, /boot\.classList\.add\("crabcode-boot--hidden"\)/);
assert.equal((rendererMain.match(/<RendererReady>/g) ?? []).length, 3);

console.log(
  "Window lifecycle audit passed: Agent and IDE close independently.",
);
