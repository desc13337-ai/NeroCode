import { test } from "node:test";
import assert from "node:assert/strict";
import {
  turnTools,
  skillAllowed,
  serverAllowed,
  forTurn,
} from "../../turnTools";
import type { PluginSessionSnapshot } from "../types";

test("concurrent chat selections never change the shared registry", async () => {
  const skill = {},
    hook = {},
    server = {};
  const shared = {
    plugins: [
      {
        qualifiedName: "demo@local",
        components: {
          skills: [skill],
          mcpServers: [server],
          hooks: [hook],
          binDir: "demo/bin",
        },
      },
    ],
    skills: [skill],
    hooks: [hook],
    mcpServers: [server],
    pathEntries: ["demo/bin"],
  } as unknown as PluginSessionSnapshot;
  await Promise.all(
    [true, false].map((disabled) =>
      turnTools.run(
        disabled
          ? { plugins: ["demo@local"], skills: ["docs"], mcp: ["server"] }
          : {},
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 2));
          const view = forTurn(shared);
          assert.equal(skillAllowed("docs"), !disabled);
          assert.equal(serverAllowed({ id: "server" }), !disabled);
          for (const list of [
            view.plugins,
            view.skills,
            view.hooks,
            view.mcpServers,
            view.pathEntries,
          ])
            assert.equal(list.length, disabled ? 0 : 1);
        },
      ),
    ),
  );
  assert.equal(forTurn(shared), shared);
  assert.equal(shared.plugins.length, 1);
});
