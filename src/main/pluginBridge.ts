import {forTurn} from "./turnTools"












import { getSnapshot } from "./crabplugins/registry";
import type { EngineOptions } from "./crabplugins/registry";
import type { PluginMcpServerDef, PluginSkill } from "./crabplugins/types";

let optionsProvider: (() => EngineOptions) | null = null;

 
export function setPluginOptionsProvider(provider: () => EngineOptions): void {
  optionsProvider = provider;
}

function engineOptions(): EngineOptions {
  return optionsProvider ? optionsProvider() : { projectRoot: null };
}

 
export async function pluginSkills(): Promise<PluginSkill[]> {
  try {
    const snapshot = await getSnapshot(engineOptions());
    return forTurn(snapshot).skills;
  } catch {
    return [];
  }
}

 
export async function pluginMcpServers(): Promise<PluginMcpServerDef[]> {
  try {
    const snapshot = await getSnapshot(engineOptions());
    return forTurn(snapshot).mcpServers;
  } catch {
    return [];
  }
}

 
export async function pluginSkillsSection(): Promise<string> {
  const skills = await pluginSkills();
  if (skills.length === 0) return "";

  const describe = (skill: PluginSkill): string => {
    const description = skill.description?.trim() || "(no description)";
    return `- /${skill.qualifiedName}: ${description} [${skill.filePath}] (from plugin ${skill.pluginName})`;
  };
  const commands = skills.filter((skill) => skill.origin === "commands");
  
  
  const reusablePluginSkills = skills.filter(
    (skill) => skill.origin !== "commands",
  );
  const sections: string[] = [];
  if (commands.length > 0) {
    sections.push(
      "## Commands provided by enabled plugins\n" +
        "When the user invokes one of these slash commands, it is a PLUGIN COMMAND, not a global skill. " +
        "Call load_plugin_command once with its qualified name and the exact user arguments. Never call load_skill for it.\n" +
        commands.map(describe).join("\n"),
    );
  }
  if (reusablePluginSkills.length > 0) {
    sections.push(
      "## Reusable skills provided by enabled plugins\n" +
        "Load these with load_plugin_skill, not load_skill.\n" +
        reusablePluginSkills.map(describe).join("\n"),
    );
  }
  return `\n\n${sections.join("\n\n")}`;
}

let cachedSummary = "- Plugins: none installed.";





export async function refreshPluginSummary(): Promise<void> {
  try {
    const snapshot = await getSnapshot(engineOptions());
    const total = snapshot.plugins.length;
    if (total === 0) {
      cachedSummary = "- Plugins: none installed.";
      return;
    }

    const enabled = snapshot.plugins.filter((plugin) => plugin.enabled);
    const names = enabled
      .slice(0, 12)
      .map((plugin) => plugin.name)
      .join(", ");
    const parts = [`- Plugins: ${enabled.length}/${total} enabled${names ? ` — ${names}` : ""}.`];

    const contributions: string[] = [];
    const commands = snapshot.skills.filter(
      (item) => item.origin === "commands",
    ).length;
    const reusableSkills = snapshot.skills.length - commands;
    if (commands > 0) contributions.push(`${commands} commands`);
    if (reusableSkills > 0) contributions.push(`${reusableSkills} skills`);
    if (snapshot.agents.length > 0) contributions.push(`${snapshot.agents.length} agents`);
    if (snapshot.mcpServers.length > 0)
      contributions.push(`${snapshot.mcpServers.length} MCP servers`);
    if (snapshot.hooks.length > 0) contributions.push(`${snapshot.hooks.length} hooks`);
    if (contributions.length > 0) {
      parts.push(`- Plugins contribute: ${contributions.join(", ")}.`);
    }

    const blocked = snapshot.plugins.filter(
      (plugin) => plugin.enabled && plugin.pendingUserConfig.length > 0,
    );
    if (blocked.length > 0) {
      parts.push(
        `- Plugins waiting for configuration: ${blocked.map((plugin) => plugin.name).join(", ")}.`,
      );
    }

    cachedSummary = parts.join("\n");
  } catch {
    cachedSummary = "- Plugins: state unavailable.";
  }
}

 
export function pluginSummary(): string {
  return cachedSummary;
}
