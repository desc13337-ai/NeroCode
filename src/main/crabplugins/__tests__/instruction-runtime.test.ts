import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";

import {
  preparePluginInstruction,
  preparePluginInvocation,
} from "../instructionRuntime";
import { loadPluginAt } from "../registry";
import type { LoadedPlugin } from "../types";

const HELLO = join(
  process.cwd(),
  "out",
  "crabplugins-fixtures",
  "marketplace",
  "plugins",
  "hello-crab",
);

async function helloPlugin(): Promise<LoadedPlugin> {
  const plugin = await loadPluginAt(HELLO, {
    kind: "plugin-dir",
    origin: HELLO,
  });
  plugin.enabled = true;
  plugin.qualifiedName = "hello-crab@fixture";
  return plugin;
}

test("preflight studies the plugin and renders the command before execution", async () => {
  const plugin = await helloPlugin();
  const prepared = await preparePluginInvocation({
    plugins: [plugin],
    invocation: '/hello-crab.hello "Ada Lovelace"',
  });

  assert.equal(prepared.ok, true);
  assert.equal(prepared.matched, true);
  if (!prepared.ok || !prepared.matched) return;
  assert.equal(prepared.kind, "command");
  assert.equal(prepared.qualifiedName, "hello-crab:hello");
  assert.match(prepared.renderedInstruction, /Greet Ada Lovelace/);
  assert.match(
    prepared.renderedInstruction,
    /Plugin files live in .*hello-crab/,
  );
  assert.match(
    prepared.study,
    /Reference plugin for the CrabCode compatible plugin engine/,
  );
  assert.match(prepared.study, /hello-crab:crab-notes \[stdio\]/);
  assert.match(prepared.study, /bin\/format-changed/);
  assert.match(prepared.agentPrompt, /completed before agent execution/i);
  assert.match(prepared.agentPrompt, /Do not call load_plugin_command/);
  assert.match(prepared.agentPrompt, /plugin: "hello-crab@fixture"/);
});

test("preflight routes reusable plugin skills separately", async () => {
  const plugin = await helloPlugin();
  const prepared = await preparePluginInstruction({
    plugins: [plugin],
    query: "hello-crab/release-notes",
    kind: "auto",
  });
  assert.equal(prepared.ok, true);
  assert.equal(prepared.matched, true);
  if (!prepared.ok || !prepared.matched) return;
  assert.equal(prepared.kind, "skill");
  assert.match(prepared.renderedInstruction, /Collect the changes/);
});

test("preflight fails closed for disabled, unconfigured and dependency-blocked plugins", async () => {
  const disabled = await helloPlugin();
  disabled.enabled = false;
  const disabledResult = await preparePluginInstruction({
    plugins: [disabled],
    query: "hello-crab:hello",
    kind: "command",
  });
  assert.equal(disabledResult.ok, false);
  assert.equal(disabledResult.matched, true);
  if (!disabledResult.ok) assert.match(disabledResult.error, /disabled/i);

  const unconfigured = await helloPlugin();
  unconfigured.pendingUserConfig = ["api-key"];
  const configResult = await preparePluginInstruction({
    plugins: [unconfigured],
    query: "hello-crab:hello",
    kind: "command",
  });
  assert.equal(configResult.ok, false);
  if (!configResult.ok) assert.match(configResult.error, /api-key/);

  const blocked = await helloPlugin();
  blocked.dependencies = [
    { name: "required-plugin", range: "^2.0.0", satisfied: false },
  ];
  const dependencyResult = await preparePluginInstruction({
    plugins: [blocked],
    query: "hello-crab:hello",
    kind: "command",
  });
  assert.equal(dependencyResult.ok, false);
  if (!dependencyResult.ok)
    assert.match(dependencyResult.error, /required-plugin/);
});
