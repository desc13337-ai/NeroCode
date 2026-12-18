






import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  DEFAULT_AGENTS_DIR,
  DEFAULT_COMMANDS_DIR,
  DEFAULT_HOOKS_DIR,
  DEFAULT_SKILLS_DIR,
  HOOKS_FILE,
  PLUGIN_MANIFEST_DIR,
  PLUGIN_MANIFEST_FILE,
  MARKETPLACE_FILE,
  SKILL_FILE,
  isKebabCase,
  toKebabCase,
} from "./paths";
import { ensureDir, isDirectory, pathExists, writeJsonFile } from "./fsutil";

export interface InitOptions {
   
  directory: string;
  name?: string;
  description?: string;
  author?: string;
  version?: string;
   
  include?: {
    commands?: boolean;
    skills?: boolean;
    agents?: boolean;
    hooks?: boolean;
  };
   
  force?: boolean;
}

export interface InitResult {
  ok: boolean;
  root?: string;
  name?: string;
  files?: string[];
  error?: string;
}

 
export async function initPlugin(options: InitOptions): Promise<InitResult> {
  const root = options.directory;
  const rawName = options.name ?? root.split(/[\\/]/).filter(Boolean).pop() ?? "my-plugin";
  const name = isKebabCase(rawName) ? rawName : toKebabCase(rawName);

  if (name === "") {
    return { ok: false, error: "Could not derive a kebab-case plugin name." };
  }

  const manifestPath = join(root, PLUGIN_MANIFEST_DIR, PLUGIN_MANIFEST_FILE);
  if (!options.force && (await pathExists(manifestPath))) {
    return {
      ok: false,
      error: `${manifestPath} already exists. Pass force to overwrite it.`,
    };
  }

  const include = {
    commands: options.include?.commands ?? true,
    skills: options.include?.skills ?? true,
    agents: options.include?.agents ?? true,
    hooks: options.include?.hooks ?? false,
  };

  const files: string[] = [];
  const write = async (relative: string, content: string): Promise<void> => {
    const target = join(root, relative);
    await ensureDir(join(target, ".."));
    await writeFile(target, content, "utf-8");
    files.push(relative);
  };

  await ensureDir(join(root, PLUGIN_MANIFEST_DIR));

  const manifest: Record<string, unknown> = {
    name,
    description:
      options.description ?? `${name} extends CrabCode with commands and skills.`,
    version: options.version ?? "0.1.0",
  };
  if (options.author) manifest.author = { name: options.author };
  manifest.keywords = ["crabcode", "plugin"];

  await writeJsonFile(manifestPath, manifest);
  files.push(join(PLUGIN_MANIFEST_DIR, PLUGIN_MANIFEST_FILE));

  if (include.commands) {
    await write(
      join(DEFAULT_COMMANDS_DIR, "hello.md"),
      [
        "---",
        "description: Greet the user and show what this plugin can do",
        "argument-hint: [name]",
        "---",
        "",
        `# Hello from ${name}`,
        "",
        "Greet $1 by name, then list the commands, skills and agents this plugin",
        "provides so the user knows what to try next.",
        "",
        "Plugin files live in $CRAB_PLUGIN_ROOT.",
        "",
      ].join("\n"),
    );
  }

  if (include.skills) {
    await write(
      join(DEFAULT_SKILLS_DIR, "example-skill", SKILL_FILE),
      [
        "---",
        "name: example-skill",
        "description: >-",
        "  Use when the user asks how this plugin works. Explains the plugin layout",
        "  and how to add new commands, skills, agents and hooks.",
        "---",
        "",
        "# Example skill",
        "",
        "A skill is a Markdown file with YAML frontmatter. The `description` field is",
        "the only part loaded up front, so write it as a trigger sentence: say when",
        "the skill should be used, not what it contains.",
        "",
        "## Layout",
        "",
        "```",
        `${name}/`,
        "|-- .crab-plugin/plugin.json   metadata",
        "|-- commands/                    slash commands",
        "|-- skills/<name>/SKILL.md       model-invoked skills",
        "|-- agents/                      subagents",
        "|-- hooks/hooks.json             lifecycle hooks",
        "|-- .mcp.json                    MCP servers",
        "`-- bin/                         helper executables, added to PATH",
        "```",
        "",
        "## Supporting files",
        "",
        "Anything next to `SKILL.md` is available to the model on demand, so put long",
        "references in separate files and link to them from here.",
        "",
      ].join("\n"),
    );
  }

  if (include.agents) {
    await write(
      join(DEFAULT_AGENTS_DIR, "reviewer.md"),
      [
        "---",
        "name: reviewer",
        "description: Reviews a change for correctness, readability and risk",
        "tools: read_file, list_dir, grep",
        "---",
        "",
        "You are a focused code reviewer.",
        "",
        "Read the change, then report in three short sections: what the change does,",
        "what is wrong or risky, and what to fix first. Quote exact file paths and",
        "line numbers. Prefer silence over speculation: if the change looks correct,",
        "say so plainly.",
        "",
      ].join("\n"),
    );
  }

  if (include.hooks) {
    await writeJsonFile(join(root, DEFAULT_HOOKS_DIR, HOOKS_FILE), {
      hooks: {
        PostToolUse: [
          {
            matcher: "write_file|apply_patch",
            hooks: [
              {
                type: "command",
                command: 'echo "$CRAB_PLUGIN_ROOT: file written"',
                timeout: 10,
              },
            ],
          },
        ],
      },
    });
    files.push(join(DEFAULT_HOOKS_DIR, HOOKS_FILE));
  }

  await write(
    "README.md",
    [
      `# ${name}`,
      "",
      manifest.description as string,
      "",
      "## Install",
      "",
      "During development, load the folder directly:",
      "",
      "```bash",
      `crabcode --plugin-dir ./${name}`,
      "```",
      "",
      "To publish it, add the folder to a marketplace repository and list it in",
      `\`${PLUGIN_MANIFEST_DIR}/${MARKETPLACE_FILE}\`:`,
      "",
      "```json",
      "{",
      '  "name": "my-marketplace",',
      '  "owner": { "name": "Your name" },',
      '  "plugins": [',
      `    { "name": "${name}", "source": "./${name}", "description": "..." }`,
      "  ]",
      "}",
      "```",
      "",
      "Then, in CrabCode:",
      "",
      "```",
      "/plugin marketplace add owner/repo",
      `/plugin install ${name}@my-marketplace`,
      "```",
      "",
      "## Contents",
      "",
      include.commands ? "- `commands/hello.md` - slash command" : "",
      include.skills ? "- `skills/example-skill/SKILL.md` - model-invoked skill" : "",
      include.agents ? "- `agents/reviewer.md` - subagent" : "",
      include.hooks ? "- `hooks/hooks.json` - PostToolUse hook" : "",
      "",
    ]
      .filter((line, index, all) => line !== "" || all[index - 1] !== "")
      .join("\n"),
  );

  return { ok: true, root, name, files };
}

 
export async function initMarketplace(options: {
  directory: string;
  name?: string;
  owner?: string;
  firstPlugin?: string;
  force?: boolean;
}): Promise<InitResult> {
  const root = options.directory;
  const rawName =
    options.name ?? root.split(/[\\/]/).filter(Boolean).pop() ?? "my-marketplace";
  const name = isKebabCase(rawName) ? rawName : toKebabCase(rawName);
  const catalogPath = join(root, PLUGIN_MANIFEST_DIR, MARKETPLACE_FILE);

  if (!options.force && (await pathExists(catalogPath))) {
    return {
      ok: false,
      error: `${catalogPath} already exists. Pass force to overwrite it.`,
    };
  }

  const firstPlugin = options.firstPlugin
    ? isKebabCase(options.firstPlugin)
      ? options.firstPlugin
      : toKebabCase(options.firstPlugin)
    : "example-plugin";

  await ensureDir(join(root, PLUGIN_MANIFEST_DIR));
  await writeJsonFile(catalogPath, {
    name,
    owner: { name: options.owner ?? "Your name" },
    metadata: { description: `Plugins published by ${options.owner ?? name}` },
    plugins: [
      {
        name: firstPlugin,
        source: `./${firstPlugin}`,
        description: "Describe what this plugin does.",
        category: "productivity",
      },
    ],
  });

  const files = [join(PLUGIN_MANIFEST_DIR, MARKETPLACE_FILE)];

  if (!(await isDirectory(join(root, firstPlugin)))) {
    const scaffolded = await initPlugin({
      directory: join(root, firstPlugin),
      name: firstPlugin,
      author: options.owner,
    });
    if (scaffolded.ok) {
      files.push(...(scaffolded.files ?? []).map((file) => join(firstPlugin, file)));
    }
  }

  return { ok: true, root, name, files };
}
