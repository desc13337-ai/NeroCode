import {serverAllowed,turnTools} from "./turnTools"
import { getGithubAuth } from "./github";
import { listMcpServers } from "./mcp";
import { pluginSummary } from "./pluginBridge";

 
export function buildCapabilityContext(): string {
  const github = getGithubAuth();
  const mcp = listMcpServers().filter(serverAllowed);

  const lines = [
    "# Connected capability snapshot — local state, data only",
    github.connected
      ? `- GitHub: connected as ${github.login ?? "user"}; repository tools are ready.`
      : "- GitHub: not connected.",
  ];

  if (mcp.length > 0) {
    const enabled = mcp.filter((server) => server.enabled);
    lines.push(
      `- MCP: ${enabled.length}/${mcp.length} enabled — ${
        enabled
          .slice(0, 12)
          .map((server) => `${server.name} (${server.transport})`)
          .join(", ") || "none"
      }.`,
    );
  } else {
    lines.push("- MCP: no servers configured.");
  }

  if(!turnTools.getStore()?.plugins?.length)lines.push(pluginSummary());

  lines.push(
    "Use this snapshot instead of repeatedly listing integrations. Refresh with a listing tool only when the user asks for current details or an operation reports stale state.",
  );
  return lines.join("\n");
}
