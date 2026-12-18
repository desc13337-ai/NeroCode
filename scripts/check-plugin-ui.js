const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");

const source = read("src/renderer/src/components/plugins/PluginsModal.tsx");
const metadata = read(
  "src/renderer/src/components/plugins/pluginMetadataI18n.ts",
);
const locale = read("src/renderer/src/components/plugins/pluginLocale.ts");
const pluginContext = read("src/renderer/src/state/PluginContext.tsx");
const pluginStore = read("src/main/pluginStore.ts");
const newSession = read("src/renderer/src/components/center/NewSession.tsx");
const newSessionCss = read("src/renderer/src/components/center/NewSession.css");
const messageItem = read("src/renderer/src/components/chat/MessageItem.tsx");
const chatCss = read("src/renderer/src/components/chat/ChatPanel.css");
const pluginCss = read("src/renderer/src/components/plugins/PluginsModal.css");

const failures = [];
for (const token of [
  "{error &&",
  "MoreVertical",
  "plugins-more",
  "plugins-customize-btn",
  "plugins-command-search",
  "plugins-tabs",
  "cmdQuery",
  "setTab",
  "copy.connectors",
  "<span>Back</span>",
]) {
  if (source.includes(token)) {
    failures.push(`removed plugin-detail token remains: ${token}`);
  }
}

if ((source.match(/aria-label=\{copy\.back\}/g) || []).length !== 2) {
  failures.push("expected two accessible icon-only Back controls");
}
if (!source.includes("plugins-detail-command-list")) {
  failures.push("direct command list is missing");
}
const menuStart = source.indexOf(
  '<div className="plugins-add-menu" role="menu">',
);
const menuEnd = source.indexOf("</div>\n                  )}", menuStart);
if (menuStart < 0 || menuEnd < 0) {
  failures.push("Add menu is missing");
} else {
  const menu = source.slice(menuStart, menuEnd);
  if ((menu.match(/className="plugins-menu-item"/g) || []).length !== 2) {
    failures.push("Add menu must contain exactly two items");
  }
}

assert.match(locale, /export function resolveSelectedPluginLocale/);
assert.match(locale, /export function descriptionForSelectedLanguage/);
assert.doesNotMatch(locale, /split\("-"\)\[0\] === "en"/);
assert.match(locale, /Script=Cyrillic/);
assert.match(locale, /export function descriptionLanguageTag/);
// The script check must never be used to discard an available description:
// that is what made every plugin look undocumented outside English.
assert.doesNotMatch(locale, /languageScripts\[lang\]\?\.test/);
assert.match(pluginContext, /englishLocale/);
assert.match(source, /descriptionLanguageTag\(item\.description, lang\)/);
assert.match(pluginContext, /function localizedEntryDescription/);
assert.ok(pluginContext.includes('relativeName.replace(/:/g, "/")'));
assert.match(pluginContext, /const locale = resolveSelectedPluginLocale/);
assert.match(pluginContext, /descriptionForSelectedLanguage/);
assert.match(pluginContext, /\}, \[api, lang\]\);/);
assert.match(pluginStore, /localizations: normalizeStoreLocalizations/);
assert.match(source, /resolveSelectedPluginLocale/);
assert.match(source, /descriptionForSelectedLanguage/);
assert.match(source, /metadataCopy\.noDescription/);
assert.match(source, /metadataCopy\.runWithPlugin/);
assert.doesNotMatch(source, /No description provided\./);
assert.match(newSession, /pluginMetadata\.runWithPlugin/);
assert.match(newSession, /ns__command-name--plugin/);
assert.match(newSession, /ns__slash-name--plugin/);
assert.match(newSessionCss, /\.ns__command-name--plugin/);
assert.match(newSessionCss, /\.ns__slash-name--plugin/);
assert.match(messageItem, /message__slash--plugin/);
assert.ok(messageItem.includes("(?::[a-z0-9_.@-]+)*"));
assert.match(chatCss, /\.message__slash--plugin/);
assert.match(pluginCss, /\.plugins-command-row strong/);

for (const lang of [
  "en",
  "zh",
  "hi",
  "es",
  "fr",
  "ar",
  "bn",
  "pt",
  "ru",
  "id",
]) {
  assert.match(metadata, new RegExp(`\\b${lang}: \\{`));
}
assert.match(metadata, /noDescription: "Описание не указано\."/);
assert.match(
  metadata,
  /runWithPlugin: "Запустить \{command\} с этим плагином"/,
);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(
  "Plugin UI regression audit passed: localized metadata and highlighted plugin commands are intact.",
);
