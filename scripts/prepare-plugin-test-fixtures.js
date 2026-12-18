const { cpSync, mkdirSync, rmSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = path.join(
  root,
  "src",
  "main",
  "crabplugins",
  "__tests__",
  "fixtures",
);
const target = path.join(root, "out", "crabplugins-fixtures");
const markdown = {
  "bare-skill/SKILL.md":
    "---\nname: bare-skill\ndescription: A single-file skill directory with no manifest at all\n---\n\n# Bare skill\n\nA folder containing only SKILL.md is a valid plugin; the folder name becomes the\nplugin name.\n",
  "broken-plugin/.crab-plugin/commands/oops.md":
    "---\ndescription: This command is in the wrong place\n---\n\nComponent directories must live at the plugin root, not inside .crab-plugin/.\n",
  "marketplace/plugins/hello-crab/README.md":
    "# hello-crab\n\nReference plugin for the CrabCode compatible plugin engine in CrabCode.\n\n| Component | File |\n| --- | --- |\n| Commands | `commands/hello.md`, `commands/git/commit.md` (`hello-crab:git:commit`) |\n| Skill | `skills/release-notes/SKILL.md` |\n| Agent | `agents/reviewer.md` |\n| Hooks | `hooks/hooks.json` (PostToolUse, SessionStart) |\n| MCP | `.mcp.json` |\n| Output style | `output-styles/reviewer-brief.md` |\n| Helper | `bin/format-changed`, added to PATH while enabled |\n\nLoad it directly during development:\n\n```bash\ncrabcode --plugin-dir ./examples/crab-marketplace/plugins/hello-crab\n```\n\nOr register the bundled marketplace and install it:\n\n```\n/plugin marketplace add ./examples/crab-marketplace\n/plugin install hello-crab@crab-examples\n```\n",
  "marketplace/plugins/hello-crab/agents/reviewer.md":
    "---\nname: reviewer\ndescription: Reviews a change for correctness, readability and risk\ntools: read_file, list_dir, grep\nmodel: inherit\n---\n\nYou are a focused code reviewer.\n\nReport in three short sections: what the change does, what is wrong or risky,\nand what to fix first. Quote exact file paths and line numbers. If the change\nlooks correct, say so plainly instead of inventing concerns.\n",
  "marketplace/plugins/hello-crab/commands/git/commit.md":
    "---\ndescription: Write a commit message from the staged diff\nallowed-tools: terminal, read_file\n---\n\n# Commit\n\nRun `git diff --staged`, then write a conventional commit message: a short\nsubject in the imperative mood, a blank line, and bullet points for anything a\nreviewer would otherwise have to reverse engineer. Do not commit; print the\nmessage and wait for approval.\n",
  "marketplace/plugins/hello-crab/commands/hello.md":
    "---\ndescription: Greet the user and summarise the plugin\nargument-hint: [name]\n---\n\n# Hello\n\nGreet $1, then list what this plugin provides: commands, skills, agents, hooks,\nan MCP server and an output style. Plugin files live in $CRAB_PLUGIN_ROOT.\n",
  "marketplace/plugins/hello-crab/output-styles/reviewer-brief.md":
    "---\nname: reviewer-brief\ndescription: Terse review-style responses with findings first\n---\n\nAnswer with findings first, one line each, ordered by severity. Add reasoning\nonly when it changes what the reader should do next. No preamble, no summary of\nthe request.\n",
  "marketplace/plugins/hello-crab/skills/release-notes/SKILL.md":
    "---\nname: release-notes\ndescription: >-\n  Use when the user asks for release notes, a changelog entry, or a summary of\n  what changed between two versions or tags.\n---\n\n# Release notes\n\nCollect the changes, group them, and write for the reader who upgrades without\nreading the diff.\n\n## Steps\n\n1. Determine the range: `git log --oneline <previous-tag>..HEAD`.\n2. Group commits into Added, Changed, Fixed and Removed. Drop noise such as\n   merge commits and formatting-only changes.\n3. Lead each entry with the user-visible effect, not the implementation.\n4. Call out breaking changes first, with the migration step inline.\n\n## Output\n\nMarkdown, newest version on top, one `##` heading per version with its date.\n",
};

rmSync(target, { recursive: true, force: true });
cpSync(source, target, { recursive: true });
for (const [relative, content] of Object.entries(markdown)) {
  const destination = path.join(target, relative);
  mkdirSync(path.dirname(destination), { recursive: true });
  writeFileSync(destination, content, "utf8");
}
console.log(
  `Prepared ${Object.keys(markdown).length} generated Markdown fixtures.`,
);
