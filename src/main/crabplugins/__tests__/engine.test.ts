









import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { compareVersionStrings, satisfies } from "../semver";
import { parseFrontmatter, toStringList } from "../frontmatter";
import {
  formatPluginId,
  isKebabCase,
  normalizeMarketplacePluginName,
  parsePluginId,
  qualifyComponentName,
  toKebabCase,
} from "../paths";
import { parseJsonc } from "../fsutil";
import {
  detectMisplacedComponentDirs,
  readManifest,
  validateManifest,
} from "../manifest";
import {
  discoverAgents,
  discoverOutputStyles,
  discoverSkills,
} from "../discovery";
import { discoverHooks, selectHooks } from "../hooks";
import { discoverBinaries, discoverMcpServers } from "../configs";
import { estimateTokens } from "../tokens";
import {
  parseMarketplaceCatalog,
  readMarketplaceCatalog,
} from "../marketplace";
import { parseSourceSpec } from "../git";
import { parsePluginArgs, tokenize } from "../cli";
import { validatePlugin } from "../validate";
import { loadPluginAt } from "../registry";
import { mergeSettingsObjects } from "../scopes";
import { pluginSkillsSection } from "../../pluginBridge";

const FIXTURES = join(process.cwd(), "out", "crabplugins-fixtures");
const MARKETPLACE = join(FIXTURES, "marketplace");
const HELLO = join(MARKETPLACE, "plugins", "hello-crab");
const BROKEN = join(FIXTURES, "broken-plugin");
const BARE = join(FIXTURES, "bare-skill");

 
 
 

test("semver ranges behave like npm", () => {
  assert.equal(satisfies("1.2.3", "^1.0.0"), true);
  assert.equal(satisfies("2.0.0", "^1.0.0"), false);
  assert.equal(satisfies("1.2.9", "~1.2.0"), true);
  assert.equal(satisfies("1.3.0", "~1.2.0"), false);
  assert.equal(satisfies("1.5.0", ">=1.2.0 <2.0.0"), true);
  assert.equal(satisfies("3.0.0", "2.x || 3.x"), true);
  assert.equal(satisfies("1.0.0", "*"), true);
  assert.equal(satisfies("1.4.0", "1.2.0 - 1.3.0"), false);
  
  assert.equal(compareVersionStrings("1.0.0-beta.2", "1.0.0") < 0, true);
  assert.equal(
    compareVersionStrings("1.0.0-beta.10", "1.0.0-beta.2") > 0,
    true,
  );
});

 
 
 

test("frontmatter parses folded scalars, lists and quotes", () => {
  const parsed = parseFrontmatter(
    [
      "---",
      "name: release-notes",
      "description: >-",
      "  Use when the user asks for",
      "  release notes.",
      "tools: read_file, grep",
      "allowed-tools:",
      "  - terminal",
      "  - read_file",
      'model: "inherit"',
      "disable-model-invocation: true",
      "---",
      "",
      "# Body",
      "",
    ].join("\n"),
  );

  assert.equal(parsed.found, true);
  assert.equal(parsed.data.name, "release-notes");
  assert.equal(
    parsed.data.description,
    "Use when the user asks for release notes.",
  );
  assert.deepEqual(toStringList(parsed.data.tools), ["read_file", "grep"]);
  assert.deepEqual(toStringList(parsed.data["allowed-tools"]), [
    "terminal",
    "read_file",
  ]);
  assert.equal(parsed.data.model, "inherit");
  assert.equal(parsed.data["disable-model-invocation"], true);
  assert.equal(parsed.body.trim(), "# Body");
});

test("a file without frontmatter keeps its whole body", () => {
  const parsed = parseFrontmatter("# Just markdown\n");
  assert.equal(parsed.found, false);
  assert.equal(parsed.body.trim(), "# Just markdown");
});

 
 
 

test("plugin ids round-trip and namespaces nest", () => {
  assert.equal(
    formatPluginId("hello-crab", "crab-examples"),
    "hello-crab@crab-examples",
  );
  assert.deepEqual(parsePluginId("hello-crab@crab-examples"), {
    plugin: "hello-crab",
    marketplace: "crab-examples",
  });
  assert.deepEqual(parsePluginId("hello-crab"), {
    plugin: "hello-crab",
    marketplace: null,
  });
  assert.equal(
    qualifyComponentName("dev", ["git"], "commit"),
    "dev:git:commit",
  );
  assert.equal(qualifyComponentName("dev", [], "commit"), "dev:commit");
  assert.equal(isKebabCase("hello-crab"), true);
  assert.equal(isKebabCase("Hello Crab"), false);
  assert.equal(toKebabCase("Hello Crab"), "hello-crab");
  assert.equal(
    normalizeMarketplacePluginName("api-tester@crabcode"),
    "api-tester",
  );
});

test("config files may contain comments and trailing commas", () => {
  const parsed = parseJsonc(
    [
      "{ // leading comment",
      '  "a": 1, /* inline */',
      '  "b": [1, 2,],',
      "}",
    ].join("\n"),
  ) as { a: number; b: number[] };
  assert.equal(parsed.a, 1);
  assert.deepEqual(parsed.b, [1, 2]);
});

 
 
 

test("a valid manifest produces no errors", async () => {
  const result = await readManifest(HELLO);
  assert.equal(result.manifest?.name, "hello-crab");
  assert.equal(result.manifest?.version, "1.0.0");
  assert.equal(
    result.diagnostics.filter((item) => item.level === "error").length,
    0,
  );
});

test("manifest validation rejects bad names, versions and paths", () => {
  const { diagnostics } = validateManifest(
    { name: "Broken Plugin", version: "not-a-version", commands: ["/etc"] },
    join(BROKEN, ".crab-plugin", "plugin.json"),
  );
  const messages = diagnostics.map((item) => item.message).join("\n");
  assert.match(messages, /kebab-case/i);
  assert.match(messages, /version/i);
  assert.match(messages, /\$\{CRAB_PLUGIN_ROOT\}|relative|absolute/i);
});

test("component directories inside .crab-plugin are reported", async () => {
  const diagnostics = await detectMisplacedComponentDirs(BROKEN);
  assert.equal(diagnostics.length > 0, true);
  assert.match(diagnostics.map((item) => item.message).join("\n"), /commands/);
});

 
 
 

test("skills and commands are discovered and namespaced", async () => {
  const manifest = (await readManifest(HELLO)).manifest;
  const { skills } = await discoverSkills(HELLO, manifest, "hello-crab");
  const names = skills.map((skill) => skill.qualifiedName).sort();

  assert.deepEqual(names, [
    "hello-crab:git:commit",
    "hello-crab:hello",
    "hello-crab:release-notes",
  ]);

  const releaseNotes = skills.find(
    (skill) => skill.qualifiedName === "hello-crab:release-notes",
  );
  assert.equal(releaseNotes?.origin, "skills");
  assert.match(releaseNotes?.description ?? "", /release notes/i);
  assert.equal(releaseNotes?.modelInvocable, true);
  assert.equal(releaseNotes!.tokenEstimate > 0, true);

  const commit = skills.find(
    (skill) => skill.qualifiedName === "hello-crab:git:commit",
  );
  assert.equal(commit?.origin, "commands");
});

test("a folder holding only SKILL.md is a plugin named after the folder", async () => {
  const plugin = await loadPluginAt(BARE, { kind: "skills-dir", origin: BARE });
  assert.equal(plugin.name, "bare-skill");
  assert.equal(plugin.components.skills.length, 1);
  assert.equal(plugin.components.skills[0].origin, "root");
  assert.equal(
    plugin.diagnostics.filter((item) => item.level === "error").length,
    0,
  );
});

test("agents and output styles are discovered", async () => {
  const manifest = (await readManifest(HELLO)).manifest;
  const { agents } = await discoverAgents(HELLO, manifest, "hello-crab");
  assert.deepEqual(
    agents.map((agent) => agent.qualifiedName),
    ["hello-crab:reviewer"],
  );
  assert.deepEqual(agents[0].tools, ["read_file", "list_dir", "grep"]);

  const { outputStyles } = await discoverOutputStyles(
    HELLO,
    manifest,
    "hello-crab",
  );
  assert.deepEqual(
    outputStyles.map((style) => style.qualifiedName),
    ["hello-crab:reviewer-brief"],
  );
});

test("hooks are grouped by event and filtered by matcher", async () => {
  const manifest = (await readManifest(HELLO)).manifest;
  const { hooks } = await discoverHooks(HELLO, manifest, "hello-crab");
  const events = hooks.map((hook) => hook.event).sort();
  assert.deepEqual(events, ["PostToolUse", "SessionStart"]);

  assert.equal(selectHooks(hooks, "PostToolUse", "write_file").length, 1);
  assert.equal(selectHooks(hooks, "PostToolUse", "read_file").length, 0);
  
  assert.equal(selectHooks(hooks, "SessionStart").length, 1);
});

test("mcp servers and bin helpers are discovered", async () => {
  const manifest = (await readManifest(HELLO)).manifest;
  const { mcpServers } = await discoverMcpServers(
    HELLO,
    manifest,
    "hello-crab",
  );
  assert.deepEqual(
    mcpServers.map((server) => server.qualifiedName),
    ["hello-crab:crab-notes"],
  );
  assert.equal(mcpServers[0].transport, "stdio");
  
  assert.equal(
    mcpServers[0].args?.some((arg) => arg.includes(HELLO)),
    true,
  );

  const binaries = await discoverBinaries(HELLO);
  assert.equal(binaries.binDir, join(HELLO, "bin"));
  assert.deepEqual(binaries.binaries, ["format-changed"]);
});

 
 
 

test("marketplace catalogs are parsed and validated", async () => {
  const read = await readMarketplaceCatalog(MARKETPLACE);
  assert.equal(read.catalog?.name, "crab-examples");
  assert.equal(read.catalog?.plugins.length, 1);
  assert.equal(read.catalog?.plugins[0].name, "hello-crab");

  const invalid = parseMarketplaceCatalog({ plugins: [] }, "memory");
  assert.equal(invalid.catalog, null);
  assert.match(invalid.diagnostics[0].message, /name/i);

  const missingEntryName = parseMarketplaceCatalog(
    { name: "m", plugins: [{ source: "./x" }] },
    "memory",
  );
  assert.equal(missingEntryName.catalog?.plugins.length, 0);
});

test("source specs cover shorthand, git, zip and local forms", () => {
  assert.equal(parseSourceSpec("owner/repo")?.kind, "github");
  assert.equal(parseSourceSpec("owner/repo@v2")?.ref, "v2");
  assert.equal(parseSourceSpec("git@host:owner/repo.git")?.kind, "git");
  assert.equal(parseSourceSpec("./local/path")?.kind, "local");
  assert.equal(parseSourceSpec(MARKETPLACE)?.kind, "local");
});

 
 
 

test("startup flags and command lines are parsed", () => {
  const parsed = parsePluginArgs([
    "--plugin-dir",
    "./my-plugin",
    "--plugin-url=one.zip two.zip",
  ]);
  assert.equal(parsed.devPluginDirs.length, 1);
  assert.deepEqual(parsed.pluginUrls, ["one.zip", "two.zip"]);

  assert.deepEqual(tokenize('install "my plugin@market"'), [
    "install",
    "my plugin@market",
  ]);
});

 
 
 

test("settings merge deeply, with the later object winning", () => {
  const merged = mergeSettingsObjects(
    { a: 1, nested: { keep: true, override: "old" } },
    { nested: { override: "new" }, b: 2 },
  );
  assert.deepEqual(merged, {
    a: 1,
    b: 2,
    nested: { keep: true, override: "new" },
  });
});

test("token estimates grow with content and never go negative", () => {
  assert.equal(estimateTokens(""), 0);
  assert.equal(estimateTokens("abcd") >= 1, true);
  assert.equal(
    estimateTokens("a".repeat(4000)) > estimateTokens("a".repeat(400)),
    true,
  );
});

test("a complete plugin passes validation and a broken one does not", async () => {
  const good = await validatePlugin(HELLO);
  assert.equal(good.ok, true);
  assert.equal(good.counts.skills, 3);
  assert.equal(good.counts.agents, 1);
  assert.equal(good.counts.mcpServers, 1);

  const bad = await validatePlugin(BROKEN);
  assert.equal(bad.ok, false);
  assert.equal(bad.errors.length > 0, true);
});

test("the plugin skills catalog does not shadow its loader", async () => {
  const section = await pluginSkillsSection();
  assert.equal(typeof section, "string");
});

test("a missing plugin directory reports an error instead of throwing", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "crabplugins-"));
  try {
    const plugin = await loadPluginAt(join(temporary, "nope"), {
      kind: "plugin-dir",
      origin: temporary,
    });
    assert.equal(plugin.enabled, false);
    assert.match(plugin.diagnostics[0].message, /does not exist/i);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
