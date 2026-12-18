const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const pkg = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8"),
);
assert.equal(fs.existsSync(path.join(root, "store")), false);
assert.deepEqual(
  Object.keys(pkg.scripts)
    .filter((name) => name === "store" || name.startsWith("store:"))
    .sort(),
  [],
);
for (const relative of ["README.md", "src/main/pluginStore.ts"]) {
  const text = fs.readFileSync(path.join(root, relative), "utf8");
  assert.doesNotMatch(
    text,
    /store\/README\.md|node store\/|Root Directory.{0,30}store/i,
  );
}
console.log("No-store audit passed: backend sources and scripts are absent.");
