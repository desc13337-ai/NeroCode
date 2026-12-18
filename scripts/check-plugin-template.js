const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const repositoryRoot = path.resolve(__dirname, "..");
const root = path.join(repositoryRoot, "examples", "crabcode-plugin-starter");
const manifestDir = path.join(root, ".crab-plugin");
const manifestPath = path.join(manifestDir, "plugin.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const supportedLanguages = [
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
];

assert.match(manifest.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
assert.equal(typeof manifest.description, "string");
assert.deepEqual(
  Object.keys(manifest.localizations).sort(),
  [...supportedLanguages].sort(),
);
for (const language of supportedLanguages) {
  assert.equal(typeof manifest.localizations[language].displayName, "string");
  assert.equal(typeof manifest.localizations[language].description, "string");
}
assert.deepEqual(fs.readdirSync(manifestDir), ["plugin.json"]);
assert.deepEqual(fs.readdirSync(root), [".crab-plugin"]);

const readme = fs.readFileSync(path.join(repositoryRoot, "README.md"), "utf8");
assert.ok(readme.includes("crabcode --plugin-dir"));
assert.ok(readme.includes("/reload-plugins"));
assert.ok(readme.includes("Plugins for developers"));
assert.ok(readme.includes("### Metadata language"));

console.log(
  "Plugin starter audit passed: one manifest, ten locales and no extra files.",
);
