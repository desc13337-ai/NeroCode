







import { basename, relative } from "node:path";
import { listFilesRecursive, readTextFile } from "./fsutil";
import {
  parsePluginInvocation,
  renderPluginInstruction,
  resolvePluginInstruction,
  type PluginInstructionKind,
  type PluginInstructionMatch,
} from "./commandRuntime";
import type { LoadedPlugin, PluginSkill } from "./types";

const MAX_INVENTORY_FILES = 120;
const MAX_DOCUMENT_FILES = 4;
const MAX_DOCUMENT_CHARS = 12_000;
const MAX_DOCUMENT_TOTAL_CHARS = 28_000;

export type PluginInstructionRequestKind = PluginInstructionKind | "auto";

export interface PreparedPluginInstruction {
  ok: true;
  matched: true;
  kind: PluginInstructionKind;
  query: string;
  arguments: string;
  pluginName: string;
  pluginId: string;
  instructionName: string;
  qualifiedName: string;
  agentPrompt: string;
  study: string;
  renderedInstruction: string;
}

export interface UnavailablePluginInstruction {
  ok: false;
  matched: true;
  query: string;
  error: string;
  candidates?: string[];
}

export interface MissingPluginInstruction {
  ok: true;
  matched: false;
  query: string;
}

export type PluginInstructionPreparation =
  | PreparedPluginInstruction
  | UnavailablePluginInstruction
  | MissingPluginInstruction;

function rel(root: string, path: string): string {
  const value = relative(root, path).replace(/\\/g, "/");
  return value || ".";
}

function cleanInline(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function authorLabel(plugin: LoadedPlugin): string {
  const author = plugin.manifest?.author;
  if (typeof author === "string") return cleanInline(author);
  return cleanInline(author?.name);
}

function componentInventory(plugin: LoadedPlugin): string[] {
  const components = plugin.components;
  const commands = components.skills.filter((item) => item.origin === "commands");
  const skills = components.skills.filter((item) => item.origin !== "commands");
  const lines = [
    `- Commands (${commands.length}): ${commands.map((item) => item.qualifiedName).join(", ") || "none"}`,
    `- Skills (${skills.length}): ${skills.map((item) => item.qualifiedName).join(", ") || "none"}`,
    `- Agents (${components.agents.length}): ${components.agents.map((item) => item.qualifiedName).join(", ") || "none"}`,
    `- MCP servers (${components.mcpServers.length}): ${components.mcpServers.map((item) => `${item.qualifiedName} [${item.transport}]`).join(", ") || "none"}`,
    `- LSP servers (${components.lspServers.length}): ${components.lspServers.map((item) => item.qualifiedName).join(", ") || "none"}`,
    `- Hooks (${components.hooks.length}): ${components.hooks.map((item) => `${item.event}${item.matcher ? ` (${item.matcher})` : ""}`).join(", ") || "none"}`,
    `- Binaries (${components.binaries.length}): ${components.binaries.join(", ") || "none"}`,
  ];
  return lines;
}

function healthLines(plugin: LoadedPlugin): string[] {
  const configNames = Object.keys(plugin.manifest?.userConfig ?? {});
  const configured = Object.keys(plugin.userConfigValues ?? {});
  const dependencies = plugin.dependencies.map((dependency) =>
    `${dependency.name}${dependency.range ? ` ${dependency.range}` : ""}: ${
      dependency.satisfied ? `satisfied${dependency.satisfiedBy ? ` by ${dependency.satisfiedBy}` : ""}` : `missing${dependency.reason ? ` (${dependency.reason})` : ""}`
    }`,
  );
  const diagnostics = plugin.diagnostics.map((diagnostic) =>
    `[${diagnostic.level}] ${diagnostic.message}${diagnostic.file ? ` (${rel(plugin.root, diagnostic.file)})` : ""}`,
  );
  return [
    `- Enabled: ${plugin.enabled ? "yes" : "no"}`,
    `- Required configuration fields: ${configNames.join(", ") || "none"}`,
    `- Configured fields (values intentionally hidden): ${configured.join(", ") || "none"}`,
    `- Pending required configuration: ${plugin.pendingUserConfig.join(", ") || "none"}`,
    `- Dependencies: ${dependencies.join("; ") || "none"}`,
    `- Diagnostics: ${diagnostics.join("; ") || "none"}`,
  ];
}

function isDocumentationPath(path: string): boolean {
  const normalized = path.replace(/\\/g, "/").toLowerCase();
  const name = basename(normalized);
  return (
    /^readme(?:\.[^.]+)?\.md$/.test(name) ||
    ["readme.md", "usage.md", "overview.md", "install.md", "getting-started.md"].includes(name) ||
    normalized.startsWith("docs/")
  );
}

async function loadStudyDocuments(
  plugin: LoadedPlugin,
  instruction: PluginSkill,
  inventory: string[],
): Promise<Array<{ path: string; content: string; clipped: boolean }>> {
  const instructionPath = rel(plugin.root, instruction.filePath).toLowerCase();
  const candidates = inventory
    .filter((path) => path.toLowerCase() !== instructionPath)
    .filter(isDocumentationPath)
    .sort((left, right) => {
      const leftReadme = basename(left).toLowerCase() === "readme.md" ? 0 : 1;
      const rightReadme = basename(right).toLowerCase() === "readme.md" ? 0 : 1;
      return leftReadme - rightReadme || left.localeCompare(right);
    })
    .slice(0, MAX_DOCUMENT_FILES);

  const documents: Array<{ path: string; content: string; clipped: boolean }> = [];
  let remaining = MAX_DOCUMENT_TOTAL_CHARS;
  for (const path of candidates) {
    if (remaining <= 0) break;
    const absolute = `${plugin.root}/${path}`;
    const raw = await readTextFile(absolute, 256 * 1024);
    if (!raw) continue;
    const allowance = Math.min(MAX_DOCUMENT_CHARS, remaining);
    const content = raw.slice(0, allowance).trim();
    if (!content) continue;
    documents.push({ path, content, clipped: raw.length > allowance });
    remaining -= content.length;
  }
  return documents;
}

function unavailableReason(plugin: LoadedPlugin): string | null {
  if (!plugin.enabled) return `Plugin "${plugin.qualifiedName}" is installed but disabled.`;
  if (plugin.pendingUserConfig.length > 0) {
    return `Plugin "${plugin.qualifiedName}" needs required configuration: ${plugin.pendingUserConfig.join(", ")}.`;
  }
  const missing = plugin.dependencies.filter((dependency) => !dependency.satisfied);
  if (missing.length > 0) {
    return `Plugin "${plugin.qualifiedName}" has unsatisfied dependencies: ${missing
      .map((dependency) => `${dependency.name}${dependency.range ? ` ${dependency.range}` : ""}`)
      .join(", ")}.`;
  }
  return null;
}

function originalPlugin(
  plugins: LoadedPlugin[],
  match: PluginInstructionMatch,
): LoadedPlugin | null {
  return (
    plugins.find(
      (plugin) =>
        plugin.root === match.plugin.root &&
        plugin.qualifiedName === match.plugin.qualifiedName,
    ) ?? null
  );
}

function candidateLabel(match: PluginInstructionMatch): string {
  return `${match.plugin.qualifiedName}:${match.instruction.name}`;
}

function resolveAnyKind(
  plugins: LoadedPlugin[],
  query: string,
  requestedKind: PluginInstructionRequestKind,
):
  | { match: PluginInstructionMatch; error?: never; candidates?: never }
  | { match: null; error: "ambiguous"; candidates: string[] }
  | { match: null; error: "not_found"; candidates?: never } {
  
  
  const sources = plugins.map((plugin) => ({ ...plugin, enabled: true }));
  const kinds: PluginInstructionKind[] =
    requestedKind === "auto" ? ["command", "skill"] : [requestedKind];
  const matches: PluginInstructionMatch[] = [];
  const ambiguous: string[] = [];

  for (const kind of kinds) {
    const resolution = resolvePluginInstruction(sources, query, kind);
    if (resolution.match) matches.push(resolution.match);
    else if (resolution.reason === "ambiguous") {
      ambiguous.push(...resolution.candidates.map(candidateLabel));
    }
  }

  const unique = new Map<string, PluginInstructionMatch>();
  for (const match of matches) {
    unique.set(
      `${match.plugin.qualifiedName}\u0000${match.plugin.root}\u0000${match.instruction.filePath}`,
      match,
    );
  }
  if (unique.size === 1 && ambiguous.length === 0) {
    return { match: [...unique.values()][0] };
  }
  if (unique.size > 1 || ambiguous.length > 0) {
    return {
      match: null,
      error: "ambiguous",
      candidates: [...new Set([
        ...ambiguous,
        ...[...unique.values()].map(candidateLabel),
      ])].sort(),
    };
  }
  return { match: null, error: "not_found" };
}

export async function buildPluginStudy(
  plugin: LoadedPlugin,
  instruction: PluginSkill,
): Promise<string> {
  const filePaths = (await listFilesRecursive(plugin.root, undefined, 4))
    .map((path) => rel(plugin.root, path))
    .filter((path) => path !== ".")
    .slice(0, MAX_INVENTORY_FILES);
  const documents = await loadStudyDocuments(plugin, instruction, filePaths);
  const manifest = plugin.manifest;
  const description = cleanInline(manifest?.description) || "not provided";
  const author = authorLabel(plugin) || "not provided";
  const source = plugin.source.origin || plugin.source.kind;
  const configDefaults = Object.keys(plugin.components.settings ?? {});

  const sections = [
    "## Plugin identity",
    `- Name: ${plugin.name}`,
    `- Installed id: ${plugin.qualifiedName}`,
    `- Version: ${manifest?.version ?? "not provided"}`,
    `- Description: ${description}`,
    `- Author: ${author}`,
    `- Source: ${source}`,
    `- Root: ${plugin.root.replace(/\\/g, "/")}`,
    `- Homepage: ${manifest?.homepage ?? "not provided"}`,
    `- Repository: ${manifest?.repository ?? "not provided"}`,
    `- License: ${manifest?.license ?? "not provided"}`,
    "",
    "## Runtime readiness",
    ...healthLines(plugin),
    `- Plugin default setting keys: ${configDefaults.join(", ") || "none"}`,
    "",
    "## Contributed capabilities",
    ...componentInventory(plugin),
    "",
    "## Selected instruction",
    `- Kind: ${instruction.origin === "commands" ? "command" : "skill"}`,
    `- Name: ${instruction.qualifiedName}`,
    `- Description: ${cleanInline(instruction.description) || "not provided"}`,
    `- Source file: ${rel(plugin.root, instruction.filePath)}`,
    `- Argument hint: ${instruction.argumentHint ?? "none"}`,
    `- Allowed tools: ${instruction.allowedTools?.join(", ") || "not restricted by frontmatter"}`,
    `- Supporting files: ${instruction.supportingFiles.map((path) => rel(plugin.root, path)).join(", ") || "none declared"}`,
    "",
    `## Plugin file inventory (bounded to ${MAX_INVENTORY_FILES} files)`,
    filePaths.length ? filePaths.map((path) => `- ${path}`).join("\n") : "- No readable files found.",
  ];

  if (documents.length > 0) {
    sections.push("", "## Installed documentation excerpts");
    for (const document of documents) {
      sections.push(
        `### ${document.path}`,
        document.content,
        document.clipped ? "[Excerpt clipped by preflight limit.]" : "",
      );
    }
  }

  return sections.filter((line, index, list) => line !== "" || list[index - 1] !== "").join("\n").trim();
}

export async function preparePluginInstruction(input: {
  plugins: LoadedPlugin[];
  query: string;
  arguments?: string;
  kind?: PluginInstructionRequestKind;
}): Promise<PluginInstructionPreparation> {
  const query = input.query.trim().replace(/^\/+/, "");
  const requestedKind = input.kind ?? "auto";
  const resolved = resolveAnyKind(input.plugins, query, requestedKind);
  if (!resolved.match) {
    if (resolved.error === "ambiguous") {
      return {
        ok: false,
        matched: true,
        query,
        error: `Plugin instruction "${query}" is ambiguous. Use a fully qualified name.`,
        candidates: resolved.candidates,
      };
    }
    return { ok: true, matched: false, query };
  }

  const plugin = originalPlugin(input.plugins, resolved.match);
  if (!plugin) {
    return {
      ok: false,
      matched: true,
      query,
      error: `The installed plugin for "${query}" disappeared during preflight. Reload plugins and retry.`,
    };
  }
  const unavailable = unavailableReason(plugin);
  if (unavailable) {
    return { ok: false, matched: true, query, error: unavailable };
  }

  const rawArguments = input.arguments ?? "";
  const match: PluginInstructionMatch = { ...resolved.match, plugin };
  const renderedInstruction = renderPluginInstruction(match, rawArguments);
  const study = await buildPluginStudy(plugin, match.instruction);
  const kind = match.kind;
  const agentPrompt = [
    "# Installed plugin preflight — completed before agent execution",
    `The CrabCode host resolved and studied the installed ${kind} /${match.instruction.qualifiedName} before this model turn.`,
    "Do not call load_plugin_command, load_plugin_skill, or load_skill for this invocation: the complete, verified local instruction is already below.",
    "",
    "# Plugin study",
    study,
    "",
    `# Resolved plugin ${kind} instructions`,
    renderedInstruction || "[The installed instruction body is empty.]",
    "",
    "# Invocation",
    `- Canonical name: /${match.instruction.qualifiedName}`,
    `- User arguments: ${rawArguments.trim() || "none"}`,
    "",
    "# Execution contract",
    "1. Use the plugin study and the resolved instruction together; do not guess how the plugin works.",
    "2. Perform the requested work with real tool calls when the instruction requires actions. Do not merely describe what the command would do.",
    `3. When using run_command for this plugin, pass plugin: ${JSON.stringify(plugin.qualifiedName)} so its root and bundled binaries are available.`,
    "4. Plugin MCP servers are addressed by their qualified names shown above. Discover their tools with mcp_list_tools before calling them.",
    "5. Respect the user's arguments and current project context. Ask only when a required value truly cannot be inferred.",
    "6. Verify tool outcomes and report failures honestly; never claim success without evidence.",
  ].join("\n");

  return {
    ok: true,
    matched: true,
    kind,
    query,
    arguments: rawArguments,
    pluginName: plugin.name,
    pluginId: plugin.qualifiedName,
    instructionName: match.instruction.name,
    qualifiedName: match.instruction.qualifiedName,
    agentPrompt,
    study,
    renderedInstruction,
  };
}

 
export async function preparePluginInvocation(input: {
  plugins: LoadedPlugin[];
  invocation: string;
  kind?: PluginInstructionRequestKind;
}): Promise<PluginInstructionPreparation> {
  const parsed = parsePluginInvocation(input.invocation);
  if (!parsed) return { ok: true, matched: false, query: "" };
  return preparePluginInstruction({
    plugins: input.plugins,
    query: parsed.query,
    arguments: parsed.arguments,
    kind: input.kind,
  });
}
