const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const ignoredDirectories = new Set([
  ".git",
  "node_modules",
  "out",
  "dist",
  "release",
  "coverage",
]);
const markdown = [];

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    if (absolute === path.join(root,"resources","nero-market")) continue;
    if (entry.isDirectory()) walk(absolute);
    else if (entry.name.toLowerCase().endsWith(".md")) {
      markdown.push(path.relative(root, absolute).replaceAll(path.sep, "/"));
    }
  }
}

walk(root);
assert.deepEqual(markdown.sort(), ["README.md"]);
const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
for (const marker of [
  "## Overview",
  "## Agent runtime",
  "## Agents",
  "## Skills",
  "## Plugins for developers",
  "### Metadata language",
  "## Model Context Protocol",
  "## Model providers",
  "## Architecture",
  "## Security model",
  ".crab/skills/<name>/SKILL.md",
  "To add a skill, ask the agent",
  "Ask the agent to install a plugin from the marketplace or create a new plugin",
  "Each enabled plugin exposes its command list to the agent",
  "To add an MCP server, ask the agent",
]) {
  assert.ok(
    readme.includes(marker),
    `README is missing product content: ${marker}`,
  );
}
for (const obsolete of [
  "## Consolidated Markdown archive",
  "AGENT_IMPROVEMENTS.md",
  "CRAB_PLUGINS.md",
  "INSTALL.md",
  "PLUGINS.md",
]) {
  assert.equal(
    readme.includes(obsolete),
    false,
    `README contains obsolete content: ${obsolete}`,
  );
}
assert.ok(readme.split(/\r?\n/).length < 300, "README must remain concise");
assert.doesNotMatch(readme, /[А-Яа-яЁё]/, "README must be written in English");
assert.equal(
  fs.existsSync(path.join(root, "examples", "crab-marketplace")),
  false,
);
console.log("Documentation audit passed: README.md is the only Markdown file.");
