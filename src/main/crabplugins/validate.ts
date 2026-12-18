







import { join } from "node:path";
import type { PluginDiagnostic } from "./types";
import {
  MARKETPLACE_FILE,
  LEGACY_PLUGIN_MANIFEST_DIR,
  PLUGIN_MANIFEST_DIR,
  PLUGIN_MANIFEST_FILE,
} from "./paths";
import { isDirectory, isFile } from "./fsutil";
import { diagnostic } from "./manifest";
import { loadPluginAt } from "./registry";
import { readMarketplaceCatalog } from "./marketplace";
import { describeEntrySource } from "./marketplace";
import { resolveInPlugin } from "./paths";

export interface ValidationReport {
  ok: boolean;
  target: string;
   
  pluginName?: string;
  version?: string | null;
  errors: PluginDiagnostic[];
  warnings: PluginDiagnostic[];
  infos: PluginDiagnostic[];
  counts: Record<string, number>;
  summary: string;
}

function split(diagnostics: PluginDiagnostic[]): {
  errors: PluginDiagnostic[];
  warnings: PluginDiagnostic[];
  infos: PluginDiagnostic[];
} {
  return {
    errors: diagnostics.filter((item) => item.level === "error"),
    warnings: diagnostics.filter((item) => item.level === "warning"),
    infos: diagnostics.filter((item) => item.level === "info"),
  };
}

 
export async function validatePlugin(root: string): Promise<ValidationReport> {
  if (!(await isDirectory(root))) {
    return {
      ok: false,
      target: root,
      errors: [diagnostic("error", `"${root}" is not a directory.`, root)],
      warnings: [],
      infos: [],
      counts: {},
      summary: `"${root}" is not a directory.`,
    };
  }

  const plugin = await loadPluginAt(root, { kind: "plugin-dir", origin: root });
  const diagnostics = [...plugin.diagnostics];

  const manifestPath = join(root, PLUGIN_MANIFEST_DIR, PLUGIN_MANIFEST_FILE);
  const compatManifestPath = join(
    root,
    LEGACY_PLUGIN_MANIFEST_DIR,
    PLUGIN_MANIFEST_FILE,
  );
  if (!(await isFile(manifestPath)) && !(await isFile(compatManifestPath))) {
    diagnostics.push(
      diagnostic(
        "warning",
        `Add ${PLUGIN_MANIFEST_DIR}/${PLUGIN_MANIFEST_FILE} so the plugin has a stable name, version and description.`,
        root,
      ),
    );
  }
  if (!(await isFile(join(root, "README.md")))) {
    diagnostics.push(
      diagnostic("info", "Add a README.md so users know what this plugin does.", root),
    );
  }
  if (plugin.manifest && !plugin.manifest.version) {
    diagnostics.push(
      diagnostic(
        "warning",
        "Add a semantic version so marketplaces can offer updates.",
        manifestPath,
      ),
    );
  }
  if (plugin.manifest && !plugin.manifest.description) {
    diagnostics.push(
      diagnostic("warning", "Add a description.", manifestPath),
    );
  }

  const counts: Record<string, number> = {
    skills: plugin.components.skills.length,
    agents: plugin.components.agents.length,
    hooks: plugin.components.hooks.length,
    mcpServers: plugin.components.mcpServers.length,
    lspServers: plugin.components.lspServers.length,
    monitors: plugin.components.monitors.length,
    outputStyles: plugin.components.outputStyles.length,
    themes: plugin.components.themes.length,
    binaries: plugin.components.binaries.length,
    tokens: plugin.tokenEstimate.total,
  };

  const parts = split(diagnostics);
  const ok = parts.errors.length === 0;

  return {
    ok,
    target: root,
    pluginName: plugin.name,
    version: plugin.version,
    ...parts,
    counts,
    summary: ok
      ? `${plugin.name} is valid: ${counts.skills} skills, ${counts.agents} agents, ${counts.hooks} hook groups, ${counts.mcpServers} MCP servers (~${counts.tokens} tokens).`
      : `${plugin.name} has ${parts.errors.length} error(s) and ${parts.warnings.length} warning(s).`,
  };
}

 
export async function validateMarketplace(
  root: string,
): Promise<ValidationReport> {
  const diagnostics: PluginDiagnostic[] = [];

  if (!(await isDirectory(root))) {
    return {
      ok: false,
      target: root,
      errors: [diagnostic("error", `"${root}" is not a directory.`, root)],
      warnings: [],
      infos: [],
      counts: {},
      summary: `"${root}" is not a directory.`,
    };
  }

  const read = await readMarketplaceCatalog(root);
  diagnostics.push(...read.diagnostics);

  let validEntries = 0;
  let brokenEntries = 0;

  for (const entry of read.catalog?.plugins ?? []) {
    const described = describeEntrySource(entry);
    if (!described.relative) {
      
      diagnostics.push(
        diagnostic(
          "info",
          `"${entry.name}" is fetched from ${described.spec}.`,
          read.catalogPath ?? root,
        ),
      );
      validEntries += 1;
      continue;
    }

    const resolved = resolveInPlugin(root, described.subpath ?? entry.name);
    if (resolved === null) {
      brokenEntries += 1;
      diagnostics.push(
        diagnostic(
          "error",
          `"${entry.name}" points outside the marketplace directory.`,
          read.catalogPath ?? root,
        ),
      );
      continue;
    }
    if (!(await isDirectory(resolved))) {
      brokenEntries += 1;
      diagnostics.push(
        diagnostic(
          "error",
          `"${entry.name}" points to "${described.subpath}", which does not exist.`,
          read.catalogPath ?? root,
        ),
      );
      continue;
    }

    const nested = await validatePlugin(resolved);
    validEntries += nested.ok ? 1 : 0;
    brokenEntries += nested.ok ? 0 : 1;
    for (const item of [...nested.errors, ...nested.warnings]) {
      diagnostics.push({
        ...item,
        message: `${entry.name}: ${item.message}`,
      });
    }
    if (!entry.description) {
      diagnostics.push(
        diagnostic(
          "warning",
          `"${entry.name}" has no description, so it will look empty in the plugin browser.`,
          read.catalogPath ?? root,
        ),
      );
    }
  }

  if (
    !(await isFile(join(root, PLUGIN_MANIFEST_DIR, MARKETPLACE_FILE))) &&
    !(await isFile(join(root, LEGACY_PLUGIN_MANIFEST_DIR, MARKETPLACE_FILE)))
  ) {
    diagnostics.push(
      diagnostic(
        "error",
        `A marketplace needs ${PLUGIN_MANIFEST_DIR}/${MARKETPLACE_FILE}.`,
        root,
      ),
    );
  }

  const parts = split(diagnostics);
  const ok = parts.errors.length === 0 && read.catalog !== null;

  return {
    ok,
    target: root,
    pluginName: read.catalog?.name,
    version: null,
    ...parts,
    counts: {
      entries: read.catalog?.plugins.length ?? 0,
      valid: validEntries,
      broken: brokenEntries,
    },
    summary: ok
      ? `${read.catalog?.name ?? "marketplace"} is valid with ${validEntries} plugin(s).`
      : `Marketplace has ${parts.errors.length} error(s).`,
  };
}





export async function validatePath(root: string): Promise<ValidationReport> {
  const asMarketplace =
    (await isFile(join(root, PLUGIN_MANIFEST_DIR, MARKETPLACE_FILE))) ||
    (await isFile(join(root, LEGACY_PLUGIN_MANIFEST_DIR, MARKETPLACE_FILE))) ||
    (await isFile(join(root, MARKETPLACE_FILE)));
  return asMarketplace ? validateMarketplace(root) : validatePlugin(root);
}

 
export function formatReport(report: ValidationReport): string {
  const lines: string[] = [report.summary, ""];
  for (const item of report.errors) lines.push(`  error    ${item.message}`);
  for (const item of report.warnings) lines.push(`  warning  ${item.message}`);
  for (const item of report.infos) lines.push(`  info     ${item.message}`);
  return lines.join("\n").trimEnd();
}
