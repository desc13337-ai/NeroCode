const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const sourceRoot = path.join(root, "src", "renderer", "src");
const publicRoot = path.join(root, "src", "renderer", "public");
const allowedRawSvg = new Set([
  "src/renderer/src/components/chat/ContextUsageControl.tsx",
  "src/renderer/src/components/icons/lucide.tsx",
  "src/renderer/src/components/icons/PluginIcon.tsx",
  "src/renderer/src/components/icons/GoogleIcon.tsx",
  "src/renderer/src/components/titlebar/TitleBar.tsx",
  // Progress ring and task glyphs are drawn geometrically, like the context
  // usage ring above; the shared icon set has no equivalent.
  "src/renderer/src/components/ui/task-list.tsx",
]);

const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".git", "out", "dist"].includes(entry.name)) continue;
    const value = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(value);
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) files.push(value);
  }
}
walk(sourceRoot);

const relative = (file) => path.relative(root, file).replaceAll(path.sep, "/");
const failures = [];
for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  const rel = relative(file);
  if (text.includes("lucide-react"))
    failures.push(`${rel}: external lucide-react import`);
  if (/<svg\b/.test(text) && !allowedRawSvg.has(rel)) {
    failures.push(`${rel}: bespoke SVG remains`);
  }
  if (/skills\.png|mcp\.png/.test(text)) {
    failures.push(`${rel}: legacy raster icon reference`);
  }
}

const libraryPath = path.join(sourceRoot, "components", "icons", "lucide.tsx");
const library = fs.readFileSync(libraryPath, "utf8");
const exported = new Set(
  [...library.matchAll(/export const (\w+) =/g)].map((match) => match[1]),
);
exported.add("LucideIcon");
exported.add("LucideProps");

for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  const importPattern =
    /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["'][^"']*(?:icons\/lucide|\.\/lucide)["']/g;
  for (const match of text.matchAll(importPattern)) {
    for (const raw of match[1].split(",")) {
      const token = raw.trim().replace(/^type\s+/, "");
      if (!token) continue;
      const imported = token.split(/\s+as\s+/)[0];
      if (!exported.has(imported))
        failures.push(`${relative(file)}: missing ${imported}`);
    }
  }
}

const iconMap = fs.readFileSync(
  path.join(sourceRoot, "components", "files", "iconMap.ts"),
  "utf8",
);
const mappedNames = new Set(
  [...iconMap.matchAll(/:\s*'([^']+)'/g)].map((match) => match[1]),
);
const folderNames = new Set(["folder", "folder-open"]);
const fileNames = new Set(["document"]);
for (const name of mappedNames) {
  if (name.startsWith("folder-")) folderNames.add(name);
  else fileNames.add(name);
}
for (const name of folderNames) {
  const file = path.join(publicRoot, "floder", `${name}.svg`);
  if (!fs.existsSync(file))
    failures.push(`missing original folder icon: ${name}.svg`);
}
for (const name of fileNames) {
  const file = path.join(
    publicRoot,
    "img",
    name.includes(".") ? name : `${name}.svg`,
  );
  if (!fs.existsSync(file))
    failures.push(`missing original file icon: ${name}`);
}
const explorerSvgCount = ["img", "floder"].reduce(
  (total, directory) =>
    total +
    fs
      .readdirSync(path.join(publicRoot, directory))
      .filter((name) => name.endsWith(".svg")).length,
  0,
);
if (explorerSvgCount !== 330) {
  failures.push(
    `expected 328 original explorer SVGs plus 2 original-style aliases, found ${explorerSvgCount}`,
  );
}

for (const file of [
  "resources/icon.png",
  "resources/icon.ico",
  "build/icon.png",
  "src/renderer/public/icon.png",
]) {
  const absolute = path.join(root, file);
  if (!fs.existsSync(absolute) || fs.statSync(absolute).size < 1000) {
    failures.push(`missing application icon: ${file}`);
  }
}

for (const [label, fileName] of [
  ["open", "agent-sidebar-mask.png"],
  ["closed", "agent-sidebar-closed-mask.png"],
]) {
  const maskPath = path.join(
    sourceRoot,
    "components",
    "titlebar",
    "icons",
    fileName,
  );
  if (!fs.existsSync(maskPath)) {
    failures.push(`missing Agent sidebar ${label} mask`);
    continue;
  }
  const png = fs.readFileSync(maskPath);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (width !== 18 || height !== 16) {
    failures.push(
      `expected 18x16 Agent sidebar ${label} mask, found ${width}x${height}`,
    );
  }
}
const titlebarCss = fs.readFileSync(
  path.join(sourceRoot, "components", "titlebar", "TitleBar.css"),
  "utf8",
);
for (const fileName of [
  "agent-sidebar-mask.png",
  "agent-sidebar-closed-mask.png",
]) {
  if (!titlebarCss.includes(`url("./icons/${fileName}")`)) {
    failures.push(`${fileName} is not used by TitleBar.css`);
  }
}
if (!/\.titlebar__nav \{[\s\S]{0,120}gap: 0;/.test(titlebarCss)) {
  failures.push("Agent titlebar navigation buttons are not tightly spaced");
}
if (
  !/\.titlebar__nav \.titlebar__icon-btn:hover \{[\s\S]{0,100}background: transparent;/.test(
    titlebarCss,
  )
) {
  failures.push("Agent titlebar navigation hover background is not transparent");
}

const packageJson = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8"),
);
if (packageJson.dependencies?.["lucide-react"])
  failures.push("package.json: lucide-react remains");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(
  `Icon audit passed: ${exported.size - 2} Lucide React icons and ${explorerSvgCount} restored original-style file/folder icons.`,
);
