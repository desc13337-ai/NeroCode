const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const pkg = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8"),
);
const workflow = fs.readFileSync(
  path.join(root, ".github/workflows/release.yml"),
  "utf8",
);
const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
const gitignore = fs.readFileSync(path.join(root, ".gitignore"), "utf8");

const requiredBuildInputs = new Set([
  pkg.build.win.icon,
  pkg.build.mac.icon,
  pkg.build.linux.icon,
  pkg.build.afterSign,
]);
if (pkg.build.nsis.include) requiredBuildInputs.add(pkg.build.nsis.include);
for (const relativePath of requiredBuildInputs) {
  assert.ok(
    fs.existsSync(path.join(root, relativePath)),
    `Missing Electron Builder input: ${relativePath}`,
  );
}
assert.doesNotMatch(gitignore, /^build\/$/m);

assert.deepEqual(pkg.build.win.target, ["nsis"]);
assert.deepEqual(pkg.build.linux.target, ["AppImage", "deb"]);
assert.deepEqual(pkg.build.mac.target, ["dmg", "zip"]);
assert.equal(pkg.build.nsis.artifactName, "CrabCode_setup_x64.${ext}");
assert.equal(pkg.build.appImage.artifactName, "CrabCode.${ext}");
assert.equal(pkg.build.deb.artifactName, "CrabCode_amd64.${ext}");
assert.equal(pkg.build.mac.artifactName, "CrabCode-arm64-mac.${ext}");

const assets = [
  "CrabCode_setup_x64.exe",
  "CrabCode.AppImage",
  "CrabCode_amd64.deb",
  "CrabCode-arm64-mac.dmg",
  "CrabCode-arm64-mac.zip",
];
for (const asset of assets) {
  assert.ok(
    workflow.includes(`release-assets/${asset}`),
    `Workflow does not publish ${asset}`,
  );
  assert.ok(
    readme.includes(`\`${asset}\``),
    `README does not document ${asset}`,
  );
}
assert.ok(
  workflow.includes("electron-builder --win nsis --x64 --publish never"),
);
assert.ok(
  workflow.includes(
    "electron-builder --linux AppImage deb --x64 --publish never",
  ),
);
assert.ok(
  workflow.includes("electron-builder --mac dmg zip --arm64 --publish never"),
);
assert.ok(workflow.includes("node-version: 22"));
assert.ok(workflow.includes("npm run ci:check"));
assert.match(pkg.scripts["ci:check"], /npm run test:docs/);
assert.match(pkg.scripts["ci:check"], /npm run test:no-store/);
assert.match(pkg.scripts["ci:check"], /npm run test:window-lifecycle/);
assert.match(pkg.scripts["build:plugins-test"], /prepare-plugin-test-fixtures/);
assert.match(workflow, /\n  pull_request:\n    branches:\n      - main\n/);
assert.match(workflow, /\npermissions:\n  contents: write\n/);
assert.match(
  workflow,
  /DRAFT_RELEASE_TAG: ci-build-\$\{\{ github\.run_id \}\}/,
);
assert.equal((workflow.match(/gh release upload/g) ?? []).length, 3);
assert.equal((workflow.match(/--clobber/g) ?? []).length, 3);
assert.match(workflow, /gh release create "\$DRAFT_RELEASE_TAG"/);
assert.match(workflow, /--draft/);
assert.doesNotMatch(workflow, /actions\/upload-artifact|retention-days:/);
assert.match(readme, /## CI builds and draft releases/);
assert.match(
  readme,
  /The draft remains unpublished until you publish it manually/,
);

console.log("Release configuration audit passed: five deterministic assets.");
