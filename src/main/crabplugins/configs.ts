









import { join } from "node:path";
import type {
  PluginDiagnostic,
  PluginLspServerDef,
  PluginManifest,
  PluginMcpServerDef,
  PluginMonitorDef,
} from "./types";
import {
  DEFAULT_BIN_DIR,
  PLUGIN_SETTINGS_FILE,
  diagnostic,
  expandInPlugin,
  qualifyComponentName,
} from "./paths";
import { isDirectory, isFile, listFiles, readJsonFile } from "./fsutil";
import { resolveComponentPaths, type ComponentPathKind } from "./manifest";

export interface McpDiscovery {
  mcpServers: PluginMcpServerDef[];
  diagnostics: PluginDiagnostic[];
}

export interface LspDiscovery {
  lspServers: PluginLspServerDef[];
  diagnostics: PluginDiagnostic[];
}

export interface MonitorDiscovery {
  monitors: PluginMonitorDef[];
  diagnostics: PluginDiagnostic[];
}

export interface BinaryDiscovery {
  binDir: string | null;
  binaries: string[];
}

export interface DefaultSettingsResult {
  settings: Record<string, unknown> | null;
  diagnostics: PluginDiagnostic[];
}

interface ConfigDocument {
  data: Record<string, unknown>;
  sourcePath: string;
}





async function readConfigDocuments(
  root: string,
  manifest: PluginManifest | null,
  kind: ComponentPathKind,
  field: string,
  diagnostics: PluginDiagnostic[],
): Promise<ConfigDocument[]> {
  const inline = (manifest as unknown as Record<string, unknown> | null)?.[field];
  if (inline && typeof inline === "object" && !Array.isArray(inline)) {
    return [{ data: inline as Record<string, unknown>, sourcePath: `${root} (plugin.json)` }];
  }

  const resolved = resolveComponentPaths(root, manifest, kind);
  diagnostics.push(...resolved.diagnostics);
  const documents: ConfigDocument[] = [];

  for (const path of resolved.paths) {
    if (!(await isFile(path))) continue;
    const read = await readJsonFile<Record<string, unknown>>(path);
    if (read.error) {
      diagnostics.push(diagnostic("error", `${field} file is not valid JSON: ${read.error}`, path));
      continue;
    }
    if (read.data && typeof read.data === "object") {
      documents.push({ data: read.data, sourcePath: path });
    }
  }
  return documents;
}

 
function entriesOf(document: ConfigDocument, field: string): Array<[string, Record<string, unknown>]> {
  const container =
    document.data[field] && typeof document.data[field] === "object"
      ? (document.data[field] as Record<string, unknown>)
      : document.data;
  const entries: Array<[string, Record<string, unknown>]> = [];
  if (Array.isArray(container)) {
    for (const item of container) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      const name = typeof record.name === "string" ? record.name : "";
      if (name !== "") entries.push([name, record]);
    }
    return entries;
  }
  for (const [name, value] of Object.entries(container)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      entries.push([name, value as Record<string, unknown>]);
    }
  }
  return entries;
}

function expandList(value: unknown, root: string): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => expandInPlugin(item, root));
  return list.length > 0 ? list : undefined;
}

function expandRecord(value: unknown, root: string): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === "string") result[key] = expandInPlugin(item, root);
    else if (typeof item === "number" || typeof item === "boolean") result[key] = String(item);
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

 
export async function discoverMcpServers(
  root: string,
  manifest: PluginManifest | null,
  pluginName: string,
): Promise<McpDiscovery> {
  const diagnostics: PluginDiagnostic[] = [];
  const documents = await readConfigDocuments(
    root,
    manifest,
    "mcpServers",
    "mcpServers",
    diagnostics,
  );
  const mcpServers: PluginMcpServerDef[] = [];

  for (const document of documents) {
    for (const [name, record] of entriesOf(document, "mcpServers")) {
      const command =
        typeof record.command === "string" ? expandInPlugin(record.command, root) : undefined;
      const url = typeof record.url === "string" ? expandInPlugin(record.url, root) : undefined;
      const declared = typeof record.type === "string" ? record.type : record.transport;
      const transport: PluginMcpServerDef["transport"] =
        declared === "sse"
          ? "sse"
          : declared === "http" || declared === "streamable-http"
            ? "http"
            : url && !command
              ? "http"
              : "stdio";

      if (transport === "stdio" && !command) {
        diagnostics.push(
          diagnostic("error", `MCP server "${name}" needs a command.`, document.sourcePath),
        );
        continue;
      }
      if (transport !== "stdio" && !url) {
        diagnostics.push(
          diagnostic("error", `MCP server "${name}" needs a url.`, document.sourcePath),
        );
        continue;
      }

      mcpServers.push({
        qualifiedName: qualifyComponentName(pluginName, [], name),
        name,
        pluginName,
        transport,
        command,
        args: expandList(record.args, root),
        env: expandRecord(record.env, root),
        url,
        headers: expandRecord(record.headers, root),
        sourcePath: document.sourcePath,
      });
    }
  }

  return { mcpServers, diagnostics };
}

 
export async function discoverLspServers(
  root: string,
  manifest: PluginManifest | null,
  pluginName: string,
): Promise<LspDiscovery> {
  const diagnostics: PluginDiagnostic[] = [];
  const documents = await readConfigDocuments(
    root,
    manifest,
    "lspServers",
    "lspServers",
    diagnostics,
  );
  const lspServers: PluginLspServerDef[] = [];

  for (const document of documents) {
    for (const [name, record] of entriesOf(document, "lspServers")) {
      const command =
        typeof record.command === "string" ? expandInPlugin(record.command, root) : "";
      if (command === "") {
        diagnostics.push(
          diagnostic("error", `LSP server "${name}" needs a command.`, document.sourcePath),
        );
        continue;
      }
      lspServers.push({
        qualifiedName: qualifyComponentName(pluginName, [], name),
        name,
        pluginName,
        command,
        args: expandList(record.args, root),
        env: expandRecord(record.env, root),
        extensions: expandList(record.extensions, root),
        languages: expandList(record.languages, root),
        rootMarkers: expandList(record.rootMarkers ?? record["root_markers"], root),
        sourcePath: document.sourcePath,
      });
    }
  }

  return { lspServers, diagnostics };
}

 
export async function discoverMonitors(
  root: string,
  manifest: PluginManifest | null,
  pluginName: string,
): Promise<MonitorDiscovery> {
  const diagnostics: PluginDiagnostic[] = [];
  const documents = await readConfigDocuments(
    root,
    manifest,
    "monitors",
    "monitors",
    diagnostics,
  );
  const monitors: PluginMonitorDef[] = [];

  for (const document of documents) {
    for (const [name, record] of entriesOf(document, "monitors")) {
      const command =
        typeof record.command === "string" ? expandInPlugin(record.command, root) : "";
      if (command === "") {
        diagnostics.push(
          diagnostic("error", `Monitor "${name}" needs a command.`, document.sourcePath),
        );
        continue;
      }
      const interval = record.intervalMs ?? record.interval ?? record["interval_ms"];
      monitors.push({
        qualifiedName: qualifyComponentName(pluginName, [], name),
        name,
        pluginName,
        command,
        args: expandList(record.args, root),
        env: expandRecord(record.env, root),
        intervalMs: typeof interval === "number" ? interval : undefined,
        description: typeof record.description === "string" ? record.description : undefined,
        sourcePath: document.sourcePath,
      });
    }
  }

  return { monitors, diagnostics };
}





export async function discoverBinaries(root: string): Promise<BinaryDiscovery> {
  const binDir = join(root, DEFAULT_BIN_DIR);
  if (!(await isDirectory(binDir))) return { binDir: null, binaries: [] };
  const binaries = (await listFiles(binDir))
    .filter((name) => name !== "" && !name.startsWith("."))
    .sort();
  return { binDir, binaries };
}





export async function readPluginDefaultSettings(
  root: string,
): Promise<DefaultSettingsResult> {
  const path = join(root, PLUGIN_SETTINGS_FILE);
  if (!(await isFile(path))) return { settings: null, diagnostics: [] };

  const read = await readJsonFile<Record<string, unknown>>(path);
  if (read.error) {
    return {
      settings: null,
      diagnostics: [
        diagnostic("warning", `settings.json is not valid JSON: ${read.error}`, path),
      ],
    };
  }
  return { settings: read.data ?? null, diagnostics: [] };
}
