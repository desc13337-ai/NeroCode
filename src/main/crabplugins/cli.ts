









import { resolve } from "node:path";
import type { PluginScope } from "./types";
import { PLUGIN_SCOPES } from "./types";
import { formatPluginId, parsePluginId } from "./paths";
import { describeScope, isPluginScope } from "./scopes";
import { formatTokenCount } from "./tokens";
import type { EngineOptions } from "./registry";
import {
  addMarketplace,
  getPlugin,
  getSnapshot,
  installPlugin,
  invalidateSnapshot,
  listMarketplaces,
  listPlugins,
  removeMarketplace,
  setEnabled,
  uninstallPlugin,
  updateMarketplace,
  updatePlugin,
} from "./registry";
import { formatReport, validatePath } from "./validate";
import { initMarketplace, initPlugin } from "./init";

export interface CommandResult {
  ok: boolean;
   
  output: string;
   
  changed?: boolean;
  error?: string;
}

const DEFAULT_SCOPE: PluginScope = "user";

function ok(output: string, changed = false): CommandResult {
  return { ok: true, output, changed };
}

function fail(error: string): CommandResult {
  return { ok: false, output: error, error };
}

 
export function tokenize(input: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quoted = false;

  for (const char of input.trim()) {
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (!quoted && /\s/.test(char)) {
      if (current !== "") tokens.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current !== "") tokens.push(current);
  return tokens;
}

 
function takeScope(tokens: string[]): { scope: PluginScope; rest: string[] } {
  const rest: string[] = [];
  let scope: PluginScope = DEFAULT_SCOPE;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === "--scope" && tokens[index + 1]) {
      const candidate = tokens[index + 1];
      if (isPluginScope(candidate)) scope = candidate;
      index += 1;
      continue;
    }
    const bare = token.replace(/^--/, "");
    if (token.startsWith("--") && isPluginScope(bare)) {
      scope = bare;
      continue;
    }
    rest.push(token);
  }

  return { scope, rest };
}

 
 
 

async function commandList(options: EngineOptions): Promise<CommandResult> {
  const { plugins } = await listPlugins(options);
  if (plugins.length === 0) {
    return ok(
      "No plugins installed. Add a marketplace with `/plugin marketplace add owner/repo`, then `/plugin install name@marketplace`.",
    );
  }

  const lines = plugins.map((plugin) => {
    const state = plugin.enabled ? "enabled " : "disabled";
    const errors = plugin.diagnostics.filter((item) => item.level === "error").length;
    const parts = [
      `${state}  ${plugin.qualifiedName}`,
      plugin.version ? `v${plugin.version}` : "",
      `${plugin.components.skills.length} skills`,
      `${plugin.components.agents.length} agents`,
      `${plugin.components.hooks.length} hooks`,
      `${plugin.components.mcpServers.length} mcp`,
      formatTokenCount(plugin.tokenEstimate.total),
      errors > 0 ? `${errors} error(s)` : "",
      plugin.scope ? describeScope(plugin.scope) : "",
    ].filter((part) => part !== "");
    return `  ${parts.join("  ·  ")}`;
  });

  return ok([`${plugins.length} plugin(s):`, ...lines].join("\n"));
}

async function commandDetails(
  id: string,
  options: EngineOptions,
): Promise<CommandResult> {
  const plugin = await getPlugin(id, options);
  if (!plugin) return fail(`No plugin matches "${id}".`);

  const lines: string[] = [
    `${plugin.qualifiedName}${plugin.version ? ` v${plugin.version}` : ""}`,
    plugin.description ?? "(no description)",
    "",
    `state       ${plugin.enabled ? "enabled" : "disabled"}${
      plugin.scope ? ` (${describeScope(plugin.scope)})` : ""
    }`,
    `location    ${plugin.root}`,
    `source      ${plugin.source.kind}${
      plugin.source.origin ? ` · ${plugin.source.origin}` : ""
    }`,
    `tokens      ${formatTokenCount(plugin.tokenEstimate.total)}`,
  ];

  const listComponent = (label: string, values: string[]): void => {
    if (values.length === 0) return;
    lines.push(`${label.padEnd(11)} ${values.join(", ")}`);
  };

  listComponent(
    "skills",
    plugin.components.skills.map((skill) => skill.qualifiedName),
  );
  listComponent(
    "agents",
    plugin.components.agents.map((agent) => agent.qualifiedName),
  );
  listComponent(
    "hooks",
    plugin.components.hooks.map(
      (hook) => `${hook.event}${hook.matcher ? `(${hook.matcher})` : ""}`,
    ),
  );
  listComponent(
    "mcp",
    plugin.components.mcpServers.map((server) => server.qualifiedName),
  );
  listComponent(
    "lsp",
    plugin.components.lspServers.map((server) => server.qualifiedName),
  );
  listComponent(
    "monitors",
    plugin.components.monitors.map((monitor) => monitor.qualifiedName),
  );
  listComponent(
    "styles",
    plugin.components.outputStyles.map((style) => style.qualifiedName),
  );
  listComponent(
    "themes",
    plugin.components.themes.map((theme) => theme.qualifiedName),
  );
  listComponent("bin", plugin.components.binaries);

  if (plugin.dependencies.length > 0) {
    lines.push(
      `dependencies ${plugin.dependencies
        .map(
          (dependency) =>
            `${dependency.name}${dependency.range ? `@${dependency.range}` : ""}${
              dependency.satisfied ? "" : " (unmet)"
            }`,
        )
        .join(", ")}`,
    );
  }

  if (plugin.diagnostics.length > 0) {
    lines.push("", "diagnostics");
    for (const item of plugin.diagnostics) {
      lines.push(`  ${item.level.padEnd(8)} ${item.message}`);
    }
  }

  return ok(lines.join("\n"));
}

async function commandMarketplaceList(
  options: EngineOptions,
): Promise<CommandResult> {
  const marketplaces = await listMarketplaces(options);
  if (marketplaces.length === 0) {
    return ok("No marketplaces registered. Add one with `/plugin marketplace add owner/repo`.");
  }
  const lines = marketplaces.map((item) => {
    const count = item.catalog?.plugins.length ?? 0;
    return `  ${item.name}  ·  ${item.kind}  ·  ${count} plugin(s)  ·  ${describeScope(
      item.scope,
    )}${item.error ? `  ·  ${item.error}` : ""}`;
  });
  return ok([`${marketplaces.length} marketplace(s):`, ...lines].join("\n"));
}

async function commandBrowse(options: EngineOptions): Promise<CommandResult> {
  const marketplaces = await listMarketplaces(options);
  const { plugins } = await listPlugins(options);
  const installed = new Set(plugins.map((plugin) => plugin.qualifiedName));

  const lines: string[] = [];
  for (const marketplace of marketplaces) {
    if (!marketplace.catalog) continue;
    lines.push(`${marketplace.name}`);
    for (const entry of marketplace.catalog.plugins) {
      const id = formatPluginId(entry.name, marketplace.name);
      lines.push(
        `  ${installed.has(id) ? "installed" : "available"}  ${id}${
          entry.description ? `  ·  ${entry.description}` : ""
        }`,
      );
    }
  }

  if (lines.length === 0) {
    return ok("No marketplace catalogs available yet.");
  }
  return ok(lines.join("\n"));
}

 
 
 





export async function runPluginCommand(
  argv: string[],
  options: EngineOptions,
): Promise<CommandResult> {
  const { scope, rest } = takeScope(argv);
  const [command, ...args] = rest;

  switch (command ?? "") {
    case "":
    case "list":
      return commandList(options);

    case "browse":
    case "search":
      return commandBrowse(options);

    case "details":
    case "info": {
      if (!args[0]) return fail("Usage: /plugin details <plugin@marketplace>");
      return commandDetails(args[0], options);
    }

    case "install": {
      if (!args[0]) return fail("Usage: /plugin install <plugin@marketplace>");
      const result = await installPlugin(args[0], scope, options);
      if (!result.ok) return fail(result.error ?? "Install failed.");
      invalidateSnapshot();
      const pending =
        result.pendingUserConfig && result.pendingUserConfig.length > 0
          ? ` Configure ${result.pendingUserConfig.join(", ")} before it can run.`
          : "";
      return ok(
        `Installed ${result.id} into ${describeScope(scope)}.${pending}`,
        true,
      );
    }

    case "uninstall":
    case "remove": {
      if (!args[0]) return fail("Usage: /plugin uninstall <plugin@marketplace>");
      const result = await uninstallPlugin(args[0], scope, options);
      if (!result.ok) return fail(result.error ?? "Uninstall failed.");
      invalidateSnapshot();
      return ok(`Uninstalled ${args[0]}.`, true);
    }

    case "enable":
    case "disable": {
      if (!args[0]) return fail(`Usage: /plugin ${command} <plugin@marketplace>`);
      const enable = command === "enable";
      const result = await setEnabled(args[0], enable, scope, options);
      if (!result.ok) return fail(result.error ?? "Could not update the plugin.");
      invalidateSnapshot();
      return ok(
        `${enable ? "Enabled" : "Disabled"} ${args[0]} in ${describeScope(scope)}.`,
        true,
      );
    }

    case "update": {
      if (!args[0]) {
        const { plugins } = await listPlugins(options);
        const updated: string[] = [];
        const failed: string[] = [];
        for (const plugin of plugins) {
          if (plugin.source.kind !== "marketplace") continue;
          const result = await updatePlugin(plugin.qualifiedName, scope, options);
          if (result.ok) updated.push(plugin.qualifiedName);
          else failed.push(`${plugin.qualifiedName}: ${result.error ?? "failed"}`);
        }
        invalidateSnapshot();
        return ok(
          [
            updated.length > 0 ? `Updated ${updated.join(", ")}.` : "Nothing to update.",
            ...failed.map((line) => `  ${line}`),
          ].join("\n"),
          updated.length > 0,
        );
      }
      const result = await updatePlugin(args[0], scope, options);
      if (!result.ok) return fail(result.error ?? "Update failed.");
      invalidateSnapshot();
      return ok(`Updated ${args[0]}.`, true);
    }

    case "marketplace": {
      const [action, value] = args;
      switch (action ?? "list") {
        case "list":
          return commandMarketplaceList(options);
        case "add": {
          if (!value) {
            return fail(
              "Usage: /plugin marketplace add <owner/repo | git URL | zip URL | path>",
            );
          }
          const result = await addMarketplace(value, scope, options);
          if (!result.ok) return fail(result.error ?? "Could not add the marketplace.");
          invalidateSnapshot();
          return ok(
            `Added marketplace ${result.name} to ${describeScope(scope)}.`,
            true,
          );
        }
        case "update": {
          if (!value) return fail("Usage: /plugin marketplace update <name>");
          const result = await updateMarketplace(value, options);
          if (!result.ok) return fail(result.error ?? "Update failed.");
          invalidateSnapshot();
          return ok(`Refreshed marketplace ${value}.`, true);
        }
        case "remove": {
          if (!value) return fail("Usage: /plugin marketplace remove <name>");
          const result = await removeMarketplace(value, scope, options);
          if (!result.ok) return fail(result.error ?? "Removal failed.");
          invalidateSnapshot();
          return ok(`Removed marketplace ${value}.`, true);
        }
        default:
          return fail(
            `Unknown marketplace action "${action}". Use list, add, update or remove.`,
          );
      }
    }

    case "validate": {
      const target = resolve(args[0] ?? options.projectRoot ?? ".");
      const report = await validatePath(target);
      return { ok: report.ok, output: formatReport(report) };
    }

    case "init": {
      const target = resolve(args[0] ?? "./my-plugin");
      const result = args.includes("--marketplace")
        ? await initMarketplace({ directory: target })
        : await initPlugin({ directory: target });
      if (!result.ok) return fail(result.error ?? "Scaffolding failed.");
      return ok(
        [
          `Created ${result.name} in ${result.root}`,
          ...(result.files ?? []).map((file) => `  ${file}`),
          "",
          `Load it with: crabcode --plugin-dir ${result.root}`,
        ].join("\n"),
      );
    }

    case "tokens": {
      const snapshot = await getSnapshot(options);
      const estimate = snapshot.tokenEstimate;
      return ok(
        [
          `Enabled plugins add about ${formatTokenCount(estimate.total)} to the context:`,
          `  skills        ${formatTokenCount(estimate.skills)}`,
          `  agents        ${formatTokenCount(estimate.agents)}`,
          `  hooks         ${formatTokenCount(estimate.hooks)}`,
          `  mcp servers   ${formatTokenCount(estimate.mcpServers)}`,
          `  output styles ${formatTokenCount(estimate.outputStyles)}`,
        ].join("\n"),
      );
    }

    case "scopes":
      return ok(
        [
          "Scopes, lowest precedence first:",
          ...PLUGIN_SCOPES.map((item) => `  ${item.padEnd(8)} ${describeScope(item)}`),
        ].join("\n"),
      );

    case "help":
      return ok(helpText());

    default:
      return fail(`Unknown command "${command}". Try /plugin help.`);
  }
}

 
export async function runReloadCommand(
  options: EngineOptions,
): Promise<CommandResult> {
  invalidateSnapshot();
  const snapshot = await getSnapshot(options);
  const active = snapshot.plugins.filter((plugin) => plugin.enabled).length;
  const commands = snapshot.skills.filter(
    (item) => item.origin === "commands",
  ).length;
  const reusableSkills = snapshot.skills.length - commands;
  return ok(
    `Reloaded ${active} plugin(s): ${commands} commands, ${reusableSkills} skills, ${snapshot.agents.length} agents, ${snapshot.hooks.length} hook groups, ${snapshot.mcpServers.length} MCP servers.`,
    true,
  );
}






export async function runSlashCommand(
  input: string,
  options: EngineOptions,
): Promise<CommandResult | null> {
  const tokens = tokenize(input);
  if (tokens.length === 0) return null;
  const head = tokens[0].replace(/^\//, "");

  if (head === "reload-plugins") return runReloadCommand(options);
  if (head === "plugin" || head === "plugins") {
    return runPluginCommand(tokens.slice(1), options);
  }
  return null;
}

 
export function parsePluginArgs(argv: string[]): {
  devPluginDirs: string[];
  pluginUrls: string[];
} {
  const devPluginDirs: string[] = [];
  const pluginUrls: string[] = [];

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const readValue = (flag: string): string | null => {
      if (token === flag) return argv[index + 1] ?? null;
      if (token.startsWith(`${flag}=`)) return token.slice(flag.length + 1);
      return null;
    };

    const dir = readValue("--plugin-dir");
    if (dir) {
      devPluginDirs.push(resolve(dir));
      if (token === "--plugin-dir") index += 1;
      continue;
    }
    const url = readValue("--plugin-url");
    if (url) {
      
      for (const item of url.split(/[\s,]+/).filter(Boolean)) pluginUrls.push(item);
      if (token === "--plugin-url") index += 1;
    }
  }

  return { devPluginDirs, pluginUrls };
}

function helpText(): string {
  return [
    "Plugin commands",
    "",
    "  /plugin                          list installed plugins",
    "  /plugin browse                   list everything offered by marketplaces",
    "  /plugin details <id>             show one plugin in full",
    "  /plugin install <id>             install plugin@marketplace",
    "  /plugin uninstall <id>           remove a plugin",
    "  /plugin enable  <id>             turn a plugin on",
    "  /plugin disable <id>             turn a plugin off",
    "  /plugin update [id]              reinstall from the marketplace",
    "  /plugin marketplace add <src>    register owner/repo, a git URL, a zip URL or a path",
    "  /plugin marketplace update <n>   refresh a marketplace",
    "  /plugin marketplace remove <n>   unregister a marketplace",
    "  /plugin marketplace list         list marketplaces",
    "  /plugin validate [path]          validate a plugin or marketplace",
    "  /plugin init [path]              scaffold a plugin (--marketplace for a catalog)",
    "  /plugin tokens                   show the context cost of enabled plugins",
    "  /reload-plugins                  reload from disk without restarting",
    "",
    "Add --scope user|project|local to write to a different settings file.",
    "",
    "Startup flags",
    "  --plugin-dir <path>              load a plugin folder directly",
    "  --plugin-url <zip>               load plugins from archives",
  ].join("\n");
}

 
export async function runCli(
  argv: string[],
  options: EngineOptions,
): Promise<CommandResult> {
  const [head, ...rest] = argv;
  if (head === "plugin" || head === "plugins") {
    return runPluginCommand(rest, options);
  }
  return runPluginCommand(argv, options);
}

export function pluginIdFromParts(plugin: string, marketplace?: string): string {
  return formatPluginId(plugin, marketplace);
}

export function splitPluginId(id: string): {
  plugin: string;
  marketplace: string | null;
} {
  return parsePluginId(id);
}
