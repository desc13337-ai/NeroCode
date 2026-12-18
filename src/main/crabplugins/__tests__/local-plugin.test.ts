import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  createLocalPlugin,
  getRegisteredLocalPluginDirs,
  refreshRegisteredLocalPluginDirs,
} from "../../pluginLocal";
import { listPlugins } from "../registry";

test("plugin creator writes and registers an engine-visible local plugin", async () => {
  const temporaryHome = await mkdtemp(join(tmpdir(), "crabcode-plugin-creator-"));
  const previousHome = process.env.HOME;
  const previousUserProfile = process.env.USERPROFILE;
  process.env.HOME = temporaryHome;
  process.env.USERPROFILE = temporaryHome;

  try {
    const created = await createLocalPlugin({
      name: "api-tester",
      description: "Tests an API from CrabCode.",
      include: { commands: true, skills: false, agents: false, hooks: false },
    });
    assert.equal(created.ok, true);
    assert.ok(created.root);

    const scan = await refreshRegisteredLocalPluginDirs();
    assert.equal(scan.changed, true);
    assert.deepEqual(getRegisteredLocalPluginDirs(), [created.root]);

    const { plugins } = await listPlugins({
      projectRoot: null,
      devPluginDirs: getRegisteredLocalPluginDirs(),
    });
    const plugin = plugins.find(
      (item) => item.qualifiedName === "api-tester@plugin-dir",
    );
    assert.ok(plugin, "created plugin must be visible to the engine immediately");
    assert.equal(plugin.enabled, true);
    assert.equal(plugin.manifest?.name, "api-tester");
    assert.equal(
      plugin.components.skills.filter((skill) => skill.origin === "commands").length,
      1,
    );
    assert.equal(plugin.diagnostics.some((item) => item.level === "error"), false);
  } finally {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    if (previousUserProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = previousUserProfile;
    await rm(temporaryHome, { recursive: true, force: true });
  }
});
