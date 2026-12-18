import assert from "node:assert/strict";
import test from "node:test";
import {
  findPluginInstruction,
  parsePluginInvocation,
  renderPluginInstruction,
  resolvePluginInstruction,
  splitPluginCommandArguments,
  type PluginInstructionSource,
} from "../commandRuntime";
import type { PluginSkill } from "../types";

function instruction(
  qualifiedName: string,
  origin: PluginSkill["origin"],
  body = "Run $1 against $2. All: $ARGUMENTS. Root: ${CRAB_PLUGIN_ROOT}",
): PluginSkill {
  return {
    qualifiedName,
    name: qualifiedName.split(":").slice(1).join(":"),
    pluginName: qualifiedName.split(":")[0],
    description: "Test instruction",
    filePath: `/plugins/${qualifiedName}.md`,
    dir: "/plugins",
    body,
    frontmatter: {},
    origin,
    supportingFiles: [],
    modelInvocable: true,
    tokenEstimate: 10,
  };
}

function plugin(enabled = true): PluginInstructionSource {
  return {
    name: "api-tester",
    qualifiedName: "api-tester@plugin-dir",
    enabled,
    root: "C:\\Users\\test\\.crab\\plugins\\local\\api-tester",
    components: {
      skills: [
        instruction("api-tester:request", "commands"),
        instruction("api-tester:api-testing", "skills"),
      ],
    },
  };
}

test("plugin command resolution stays separate from plugin skills", () => {
  const source = plugin();
  assert.equal(
    findPluginInstruction([source], "/api-tester:request", "command")
      ?.instruction.origin,
    "commands",
  );
  assert.equal(
    findPluginInstruction([source], "api-tester.request", "command")
      ?.instruction.qualifiedName,
    "api-tester:request",
  );
  assert.equal(
    findPluginInstruction([source], "api-tester:request", "skill"),
    null,
  );
});

test("disabled plugins cannot provide runnable commands", () => {
  assert.equal(
    findPluginInstruction([plugin(false)], "api-tester:request", "command"),
    null,
  );
});

test("plugin command arguments support quotes and positional variables", () => {
  assert.deepEqual(splitPluginCommandArguments('GET "https://example.com/a b"'), [
    "GET",
    "https://example.com/a b",
  ]);
  const source = plugin();
  const command = source.components.skills[0];
  const rendered = renderPluginInstruction(
    command,
    'GET "https://example.com/a b"',
    source.root,
  );
  assert.match(rendered, /Run GET against https:\/\/example\.com\/a b\./);
  assert.match(rendered, /All: GET "https:\/\/example\.com\/a b"\./);
  assert.match(rendered, /Root: C:\/Users\/test\/\.crab\/plugins\/local\/api-tester/);
});


test("slash, dotted, marketplace-qualified and unique-short aliases resolve", () => {
  const source = plugin();
  assert.equal(
    findPluginInstruction([source], "api-tester/request", "command")?.instruction.name,
    "request",
  );
  assert.equal(
    findPluginInstruction([source], "api-tester@plugin-dir.request", "command")
      ?.plugin.qualifiedName,
    "api-tester@plugin-dir",
  );
  assert.equal(
    findPluginInstruction([source], "request", "command")?.instruction.name,
    "request",
  );
  assert.deepEqual(parsePluginInvocation('/api-tester:request GET "a b"'), {
    query: "api-tester:request",
    arguments: 'GET "a b"',
  });
});

test("ambiguous command aliases fail closed and report candidates", () => {
  const first = plugin();
  const second = {
    ...plugin(),
    qualifiedName: "api-tester@other-market",
    root: "/plugins/other/api-tester",
  };
  const ambiguous = resolvePluginInstruction(
    [first, second],
    "api-tester:request",
    "command",
  );
  assert.equal(ambiguous.match, null);
  assert.equal(ambiguous.reason, "ambiguous");
  assert.equal(ambiguous.candidates.length, 2);
  assert.equal(
    findPluginInstruction(
      [first, second],
      "api-tester@other-market/request",
      "command",
    )?.plugin.qualifiedName,
    "api-tester@other-market",
  );
});
