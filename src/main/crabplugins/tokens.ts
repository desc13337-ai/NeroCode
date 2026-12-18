







import type { PluginComponents, PluginTokenEstimate } from "./types";
import { emptyTokenEstimate } from "./types";

 
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.trim().length / 4));
}

 
export const CATALOG_ENTRY_OVERHEAD = 8;

export function estimateSkillCatalogTokens(name: string, description: string): number {
  return estimateTokens(name) + estimateTokens(description) + CATALOG_ENTRY_OVERHEAD;
}

 
export function estimateComponentTokens(
  components: PluginComponents,
): PluginTokenEstimate {
  const estimate = emptyTokenEstimate();

  for (const skill of components.skills) estimate.skills += skill.tokenEstimate;
  for (const agent of components.agents) estimate.agents += agent.tokenEstimate;
  for (const style of components.outputStyles) {
    estimate.outputStyles += CATALOG_ENTRY_OVERHEAD + estimateTokens(style.name);
  }

  
  for (const hook of components.hooks) {
    estimate.hooks += CATALOG_ENTRY_OVERHEAD + estimateTokens(hook.event);
  }
  for (const server of components.mcpServers) {
    estimate.mcpServers += CATALOG_ENTRY_OVERHEAD + estimateTokens(server.name);
  }
  for (const server of components.lspServers) {
    estimate.lspServers += CATALOG_ENTRY_OVERHEAD + estimateTokens(server.name);
  }
  for (const monitor of components.monitors) {
    estimate.monitors +=
      CATALOG_ENTRY_OVERHEAD +
      estimateTokens(monitor.name) +
      estimateTokens(monitor.description ?? "");
  }

  estimate.total =
    estimate.skills +
    estimate.agents +
    estimate.hooks +
    estimate.mcpServers +
    estimate.lspServers +
    estimate.monitors +
    estimate.outputStyles;
  return estimate;
}

export function sumTokenEstimates(
  estimates: PluginTokenEstimate[],
): PluginTokenEstimate {
  const total = emptyTokenEstimate();
  for (const estimate of estimates) {
    total.skills += estimate.skills;
    total.agents += estimate.agents;
    total.hooks += estimate.hooks;
    total.mcpServers += estimate.mcpServers;
    total.lspServers += estimate.lspServers;
    total.monitors += estimate.monitors;
    total.outputStyles += estimate.outputStyles;
    total.total += estimate.total;
  }
  return total;
}

export function formatTokenCount(count: number): string {
  if (count < 1000) return `${count}`;
  return `${(count / 1000).toFixed(count < 10_000 ? 1 : 0)}k`;
}
