const { readdirSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");

const directory = join(
  "out",
  "crabplugins-test",
  "src",
  "main",
  "crabplugins",
  "__tests__",
);
const files = readdirSync(directory)
  .filter((name) => name.endsWith(".test.js"))
  .sort()
  .map((name) => join(directory, name));
if (files.length === 0) {
  console.error("No compiled plugin tests found.");
  process.exit(1);
}
const result = spawnSync(process.execPath, ["--test", ...files], {
  stdio: "inherit",
});
rmSync(join("out", "crabplugins-fixtures"), {
  recursive: true,
  force: true,
});
process.exit(result.status ?? 1);
