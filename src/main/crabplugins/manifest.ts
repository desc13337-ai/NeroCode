










import { join } from "node:path";
import type {
  PluginAuthor,
  PluginDependency,
  PluginDiagnostic,
  PluginManifest,
  PluginUserConfigField,
} from "./types";
import {
  COMPONENT_DIRS,
  DEFAULT_AGENTS_DIR,
  DEFAULT_COMMANDS_DIR,
  DEFAULT_HOOKS_DIR,
  DEFAULT_MONITORS_DIR,
  DEFAULT_OUTPUT_STYLES_DIR,
  DEFAULT_SKILLS_DIR,
  DEFAULT_THEMES_DIR,
  HOOKS_FILE,
  LSP_FILE,
  MCP_FILE,
  MONITORS_FILE,
  LEGACY_PLUGIN_MANIFEST_DIR,
  PLUGIN_MANIFEST_DIR,
  PLUGIN_MANIFEST_FILE,
  diagnostic,
  directoryPluginName,
  isKebabCase,
  isPluginRelativePath,
  resolveInPlugin,
  toKebabCase,
} from "./paths";
import { isDirectory, isFile, readJsonFile } from "./fsutil";
import { isValidVersion } from "./semver";

export { diagnostic };

export type ComponentPathKind =
  | "skills"
  | "commands"
  | "agents"
  | "hooks"
  | "mcpServers"
  | "lspServers"
  | "outputStyles"
  | "themes"
  | "monitors";

export interface ComponentPathRule {
   
  field: string;
   
  defaultPath: string;
   
  mode: "add" | "replace";
   
  target: "dir" | "file";
   
  experimental?: boolean;
}

export const COMPONENT_PATH_RULES: Record<ComponentPathKind, ComponentPathRule> = {
  skills: {
    field: "skills",
    defaultPath: DEFAULT_SKILLS_DIR,
    mode: "add",
    target: "dir",
  },
  commands: {
    field: "commands",
    defaultPath: DEFAULT_COMMANDS_DIR,
    mode: "replace",
    target: "dir",
  },
  agents: {
    field: "agents",
    defaultPath: DEFAULT_AGENTS_DIR,
    mode: "replace",
    target: "dir",
  },
  hooks: {
    field: "hooks",
    defaultPath: join(DEFAULT_HOOKS_DIR, HOOKS_FILE),
    mode: "replace",
    target: "file",
  },
  mcpServers: {
    field: "mcpServers",
    defaultPath: MCP_FILE,
    mode: "replace",
    target: "file",
  },
  lspServers: {
    field: "lspServers",
    defaultPath: LSP_FILE,
    mode: "replace",
    target: "file",
  },
  outputStyles: {
    field: "outputStyles",
    defaultPath: DEFAULT_OUTPUT_STYLES_DIR,
    mode: "replace",
    target: "dir",
  },
  themes: {
    field: "themes",
    defaultPath: DEFAULT_THEMES_DIR,
    mode: "replace",
    target: "dir",
    experimental: true,
  },
  monitors: {
    field: "monitors",
    defaultPath: join(DEFAULT_MONITORS_DIR, MONITORS_FILE),
    mode: "replace",
    target: "file",
    experimental: true,
  },
};

 
export const KNOWN_MANIFEST_FIELDS = new Set([
  "name",
  "displayName",
  "version",
  "description",
  "author",
  "homepage",
  "repository",
  "license",
  "keywords",
  "metadata",
  "localizations",
  "skills",
  "commands",
  "agents",
  "hooks",
  "mcpServers",
  "lspServers",
  "outputStyles",
  "experimental",
  "dependencies",
  "userConfig",
  "channels",
]);

 
export function normalizePathList(value: unknown): string[] {
  if (typeof value === "string") return value.trim() === "" ? [] : [value.trim()];
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter((item) => item !== "");
  }
  return [];
}

export function manifestAuthorName(author: PluginManifest["author"]): string | null {
  if (typeof author === "string") return author;
  if (author && typeof author === "object" && typeof author.name === "string") {
    return author.name;
  }
  return null;
}

export function manifestDisplayName(
  manifest: PluginManifest | null,
  fallback: string,
): string {
  if (!manifest) return fallback;
  return manifest.displayName?.trim() || manifest.name || fallback;
}

function normalizeAuthor(value: unknown): PluginAuthor | string | undefined {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.name === "string") {
      return {
        name: record.name,
        email: typeof record.email === "string" ? record.email : undefined,
        url: typeof record.url === "string" ? record.url : undefined,
      };
    }
  }
  return undefined;
}

function normalizeDependencies(
  value: unknown,
  file: string,
  diagnostics: PluginDiagnostic[],
): PluginDependency[] | undefined {
  if (value === undefined) return undefined;
  const list = Array.isArray(value) ? value : [value];
  const dependencies: PluginDependency[] = [];
  for (const item of list) {
    if (typeof item === "string") {
      dependencies.push({ name: item });
      continue;
    }
    if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      if (typeof record.name === "string") {
        dependencies.push({
          name: record.name,
          version: typeof record.version === "string" ? record.version : undefined,
          optional: record.optional === true,
        });
        continue;
      }
    }
    diagnostics.push(
      diagnostic("warning", "A dependency entry needs a name and was ignored.", file),
    );
  }
  return dependencies;
}

function normalizeUserConfig(
  value: unknown,
  file: string,
  diagnostics: PluginDiagnostic[],
): Record<string, PluginUserConfigField> | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    diagnostics.push(diagnostic("warning", "userConfig must be an object.", file));
    return undefined;
  }
  const fields: Record<string, PluginUserConfigField> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw !== "object" || raw === null) continue;
    const record = raw as Record<string, unknown>;
    const type = record.type;
    fields[key] = {
      type:
        type === "string" || type === "number" || type === "boolean" || type === "select"
          ? type
          : "string",
      description: typeof record.description === "string" ? record.description : undefined,
      default:
        typeof record.default === "string" ||
        typeof record.default === "number" ||
        typeof record.default === "boolean"
          ? record.default
          : undefined,
      required: record.required === true,
      options: Array.isArray(record.options)
        ? record.options.filter((item): item is string => typeof item === "string")
        : undefined,
      secret: record.secret === true,
    };
  }
  return fields;
}

export interface ManifestValidation {
  manifest: PluginManifest | null;
  diagnostics: PluginDiagnostic[];
}

 
export function validateManifest(raw: unknown, file: string): ManifestValidation {
  const diagnostics: PluginDiagnostic[] = [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    diagnostics.push(diagnostic("error", "plugin.json must contain a JSON object.", file));
    return { manifest: null, diagnostics };
  }

  const record = raw as Record<string, unknown>;
  const rawName = typeof record.name === "string" ? record.name.trim() : "";
  if (rawName === "") {
    diagnostics.push(diagnostic("error", 'plugin.json needs a "name".', file));
    return { manifest: null, diagnostics };
  }
  if (!isKebabCase(rawName)) {
    diagnostics.push(
      diagnostic(
        "error",
        `Plugin name "${rawName}" must be kebab-case, for example "${toKebabCase(rawName) || "my-plugin"}".`,
        file,
      ),
    );
  }

  if (record.version !== undefined) {
    if (typeof record.version !== "string" || !isValidVersion(record.version)) {
      diagnostics.push(
        diagnostic("warning", "version should be semantic, for example 1.0.0.", file),
      );
    }
  }
  if (record.description !== undefined && typeof record.description !== "string") {
    diagnostics.push(diagnostic("warning", "description must be a string.", file));
  }

  for (const [kind, rule] of Object.entries(COMPONENT_PATH_RULES)) {
    const source = rule.experimental
      ? (record.experimental as Record<string, unknown> | undefined)?.[rule.field]
      : record[rule.field];
    if (source === undefined) continue;
    
    if (typeof source === "object" && !Array.isArray(source)) continue;
    const paths = normalizePathList(source);
    if (paths.length === 0) {
      diagnostics.push(
        diagnostic("warning", `${kind} must be a path or an array of paths.`, file),
      );
      continue;
    }
    for (const path of paths) {
      if (!isPluginRelativePath(path)) {
        diagnostics.push(
          diagnostic(
            "error",
            `${kind} path "${path}" must be relative to the plugin folder. Use \${CRAB_PLUGIN_ROOT} instead of an absolute path.`,
            file,
          ),
        );
      }
    }
  }

  for (const key of Object.keys(record)) {
    if (!KNOWN_MANIFEST_FIELDS.has(key)) {
      diagnostics.push(
        diagnostic("info", `Unknown manifest field "${key}" is kept but ignored.`, file),
      );
    }
  }

  const manifest: PluginManifest = {
    name: rawName,
    displayName: typeof record.displayName === "string" ? record.displayName : undefined,
    version: typeof record.version === "string" ? record.version : undefined,
    description: typeof record.description === "string" ? record.description : undefined,
    author: normalizeAuthor(record.author),
    homepage: typeof record.homepage === "string" ? record.homepage : undefined,
    repository: typeof record.repository === "string" ? record.repository : undefined,
    license: typeof record.license === "string" ? record.license : undefined,
    keywords: Array.isArray(record.keywords)
      ? record.keywords.filter((item): item is string => typeof item === "string")
      : undefined,
    metadata:
      record.metadata && typeof record.metadata === "object"
        ? (record.metadata as Record<string, unknown>)
        : undefined,
    localizations: record.localizations && typeof record.localizations === "object" && !Array.isArray(record.localizations) ? record.localizations as PluginManifest["localizations"] : undefined,
    dependencies: normalizeDependencies(record.dependencies, file, diagnostics),
    userConfig: normalizeUserConfig(record.userConfig, file, diagnostics),
    channels:
      record.channels && typeof record.channels === "object"
        ? (record.channels as Record<string, unknown>)
        : undefined,
  };

  
  for (const field of [
    "skills",
    "commands",
    "agents",
    "hooks",
    "mcpServers",
    "lspServers",
    "outputStyles",
    "experimental",
  ] as const) {
    if (record[field] !== undefined) {
      (manifest as unknown as Record<string, unknown>)[field] = record[field];
    }
  }

  return { manifest, diagnostics };
}

export interface ManifestReadResult {
  manifest: PluginManifest | null;
  manifestPath: string | null;
  diagnostics: PluginDiagnostic[];
   
  hasManifestFile: boolean;
   
  legacy: boolean;
}





export async function readManifest(root: string): Promise<ManifestReadResult> {
  const canonical = join(root, PLUGIN_MANIFEST_DIR, PLUGIN_MANIFEST_FILE);
  const compat = join(root, LEGACY_PLUGIN_MANIFEST_DIR, PLUGIN_MANIFEST_FILE);
  const legacyPath = join(root, PLUGIN_MANIFEST_FILE);
  const diagnostics: PluginDiagnostic[] = [];

  let path: string | null = null;
  let legacy = false;
  if (await isFile(canonical)) {
    path = canonical;
  } else if (await isFile(compat)) {
    
    path = compat;
  } else if (await isFile(legacyPath)) {
    path = legacyPath;
    legacy = true;
    diagnostics.push(
      diagnostic(
        "warning",
        `Move ${PLUGIN_MANIFEST_FILE} into ${PLUGIN_MANIFEST_DIR}/ so other tools can find this plugin.`,
        legacyPath,
      ),
    );
  }

  if (!path) {
    return {
      manifest: null,
      manifestPath: null,
      diagnostics,
      hasManifestFile: false,
      legacy: false,
    };
  }

  const read = await readJsonFile(path);
  if (read.error) {
    diagnostics.push(diagnostic("error", `plugin.json is not valid JSON: ${read.error}`, path));
    return {
      manifest: null,
      manifestPath: path,
      diagnostics,
      hasManifestFile: true,
      legacy,
    };
  }

  const validation = validateManifest(read.data, path);
  diagnostics.push(...validation.diagnostics);
  return {
    manifest: validation.manifest,
    manifestPath: path,
    diagnostics,
    hasManifestFile: true,
    legacy,
  };
}





export async function detectMisplacedComponentDirs(
  root: string,
): Promise<PluginDiagnostic[]> {
  const diagnostics: PluginDiagnostic[] = [];
  const manifestDir = join(root, PLUGIN_MANIFEST_DIR);
  if (!(await isDirectory(manifestDir))) return diagnostics;

  for (const dir of COMPONENT_DIRS) {
    const misplaced = join(manifestDir, dir);
    if (await isDirectory(misplaced)) {
      diagnostics.push(
        diagnostic(
          "error",
          `Move ${dir}/ out of ${PLUGIN_MANIFEST_DIR}/ to the plugin root. Only ${PLUGIN_MANIFEST_FILE} belongs in ${PLUGIN_MANIFEST_DIR}/.`,
          misplaced,
        ),
      );
    }
  }
  return diagnostics;
}

export interface ResolvedComponentPaths {
  paths: string[];
  diagnostics: PluginDiagnostic[];
}





export function resolveComponentPaths(
  root: string,
  manifest: PluginManifest | null,
  kind: ComponentPathKind,
): ResolvedComponentPaths {
  const rule = COMPONENT_PATH_RULES[kind];
  const diagnostics: PluginDiagnostic[] = [];
  const declaredRaw = rule.experimental
    ? (manifest?.experimental as Record<string, unknown> | undefined)?.[rule.field]
    : (manifest as unknown as Record<string, unknown> | null)?.[rule.field];

  
  const declared =
    typeof declaredRaw === "object" && declaredRaw !== null && !Array.isArray(declaredRaw)
      ? []
      : normalizePathList(declaredRaw);

  const paths: string[] = [];
  const pushDefault = (): void => {
    paths.push(join(root, ...rule.defaultPath.split(/[\\/]/)));
  };

  if (declared.length === 0 || rule.mode === "add") pushDefault();

  for (const entry of declared) {
    const resolved = resolveInPlugin(root, entry);
    if (!resolved) {
      diagnostics.push(
        diagnostic(
          "error",
          `${rule.field} path "${entry}" points outside the plugin folder and was ignored.`,
          root,
        ),
      );
      continue;
    }
    if (!paths.includes(resolved)) paths.push(resolved);
  }

  return { paths, diagnostics };
}

 
export function fallbackPluginName(root: string): string {
  return directoryPluginName(root);
}
