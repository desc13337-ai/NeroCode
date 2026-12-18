








 
export const PLUGIN_SCOPES = ["user", "project", "local", "managed"] as const;
export type PluginScope = (typeof PLUGIN_SCOPES)[number];

export interface PluginAuthor {
  name: string;
  email?: string;
  url?: string;
}

export interface PluginUserConfigField {
  type?: "string" | "number" | "boolean" | "select";
  description?: string;
  default?: string | number | boolean;
  required?: boolean;
  options?: string[];
   
  secret?: boolean;
}

export type PluginUserConfigValue = string | number | boolean | null;

 
export type PluginDependencyRef = string | { name: string; version?: string };

export interface PluginDependency {
  name: string;
  version?: string;
  optional?: boolean;
}

export interface PluginExperimentalConfig {
  themes?: string | string[];
  monitors?: string | string[] | Record<string, unknown>;
  [key: string]: unknown;
}

export interface PluginLocalization { displayName?:string; description?:string; commands?:Record<string,string|{description?:string}>; skills?:Record<string,string|{description?:string}>; }
export interface PluginManifest {
   
  name: string;
  displayName?: string;
  version?: string;
  description?: string;
  author?: PluginAuthor | string;
  homepage?: string;
  repository?: string;
  license?: string;
  keywords?: string[];
  metadata?: Record<string, unknown>;
  localizations?: Record<string,PluginLocalization>;
   
  skills?: string | string[];
  commands?: string | string[];
  agents?: string | string[];
  hooks?: string | string[];
  mcpServers?: string | string[];
  lspServers?: string | string[];
  outputStyles?: string | string[];
  experimental?: PluginExperimentalConfig;
  dependencies?: PluginDependency[];
  userConfig?: Record<string, PluginUserConfigField>;
  channels?: Record<string, unknown>;
}

 
 
 

export interface SkillFrontmatter {
  name?: string;
  description?: string;
  "argument-hint"?: string;
  "allowed-tools"?: string | string[];
  tools?: string | string[];
  model?: string;
  "disable-model-invocation"?: boolean;
  [key: string]: unknown;
}

export interface PluginSkill {
   
  qualifiedName: string;
  name: string;
  pluginName: string;
  description: string;
  filePath: string;
  dir: string;
  body: string;
  frontmatter: SkillFrontmatter;
   
  origin: "root" | "skills" | "commands";
   
  supportingFiles: string[];
   
  modelInvocable: boolean;
  tokenEstimate: number;
  argumentHint?: string;
  allowedTools?: string[];
  model?: string;
}

export interface AgentFrontmatter {
  name?: string;
  description?: string;
  tools?: string | string[];
  model?: string;
  [key: string]: unknown;
}

export interface PluginAgent {
  qualifiedName: string;
  name: string;
  pluginName: string;
  description: string;
  filePath: string;
  prompt: string;
  tools: string[];
  model?: string;
  frontmatter: AgentFrontmatter;
  tokenEstimate: number;
}

 
export const PLUGIN_HOOK_EVENTS = [
  "PreToolUse",
  "PostToolUse",
  "UserPromptSubmit",
  "Notification",
  "Stop",
  "SubagentStop",
  "PreCompact",
  "SessionStart",
  "SessionEnd",
] as const;
export type PluginHookEvent = (typeof PLUGIN_HOOK_EVENTS)[number];

export interface PluginHookAction {
  type: "command";
  command: string;
   
  timeout?: number;
}

export interface PluginHook {
  pluginName: string;
  event: PluginHookEvent;
   
  matcher?: string;
  hooks: PluginHookAction[];
  sourcePath: string;
   
  pluginRoot: string;
}

export interface PluginMcpServerDef {
  qualifiedName: string;
  name: string;
  pluginName: string;
  transport: "stdio" | "http" | "sse";
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  sourcePath: string;
}

export interface PluginLspServerDef {
  qualifiedName: string;
  name: string;
  pluginName: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
  extensions?: string[];
  languages?: string[];
  rootMarkers?: string[];
  sourcePath: string;
}

export interface PluginMonitorDef {
  qualifiedName: string;
  name: string;
  pluginName: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
  intervalMs?: number;
  description?: string;
  sourcePath: string;
}

export interface PluginOutputStyle {
  qualifiedName: string;
  name: string;
  pluginName: string;
  description: string;
  prompt: string;
  filePath: string;
  tokenEstimate: number;
}

export interface PluginTheme {
  qualifiedName: string;
  name: string;
  pluginName: string;
  filePath: string;
  data: Record<string, unknown>;
}

export interface PluginComponents {
  skills: PluginSkill[];
  agents: PluginAgent[];
  hooks: PluginHook[];
  mcpServers: PluginMcpServerDef[];
  lspServers: PluginLspServerDef[];
  monitors: PluginMonitorDef[];
  outputStyles: PluginOutputStyle[];
  themes: PluginTheme[];
  binDir: string | null;
  binaries: string[];
   
  settings: Record<string, unknown> | null;
}

export function emptyComponents(): PluginComponents {
  return {
    skills: [],
    agents: [],
    hooks: [],
    mcpServers: [],
    lspServers: [],
    monitors: [],
    outputStyles: [],
    themes: [],
    binDir: null,
    binaries: [],
    settings: null,
  };
}

 
 
 

export type DiagnosticLevel = "error" | "warning" | "info";

export interface PluginDiagnostic {
  level: DiagnosticLevel;
  message: string;
  file?: string;
}

export interface PluginTokenEstimate {
  skills: number;
  agents: number;
  hooks: number;
  mcpServers: number;
  lspServers: number;
  monitors: number;
  outputStyles: number;
  total: number;
}

export function emptyTokenEstimate(): PluginTokenEstimate {
  return {
    skills: 0,
    agents: 0,
    hooks: 0,
    mcpServers: 0,
    lspServers: 0,
    monitors: 0,
    outputStyles: 0,
    total: 0,
  };
}

 
 
 

export type PluginSourceKind =
  | "marketplace"
  | "plugin-dir"
  | "plugin-url"
  | "skills-dir";

export interface PluginSourceRef {
  kind: PluginSourceKind;
   
  marketplace?: string;
   
  origin?: string;
}

export type MarketplaceEntrySource =
  | string
  | { source: "github"; repo: string; ref?: string; path?: string }
  | { source: "git"; url: string; ref?: string; path?: string }
  | { source: "url"; url: string }
  | { source: "local"; path: string };

export interface MarketplacePluginEntry {
  name: string;
  source?: MarketplaceEntrySource;
  description?: string;
  version?: string;
  author?: PluginAuthor | string;
  category?: string;
  keywords?: string[];
  homepage?: string;
  license?: string;
   
  strict?: boolean;
}

export interface MarketplaceCatalog {
  name: string;
  owner?: PluginAuthor;
  metadata?: Record<string, unknown>;
  plugins: MarketplacePluginEntry[];
}

export type MarketplaceKind = "github" | "git" | "local" | "url" | "builtin";

export interface RegisteredMarketplace {
  name: string;
  spec: string;
  kind: MarketplaceKind;
  localPath: string;
  catalogPath?: string;
  catalog?: MarketplaceCatalog;
  scope: PluginScope;
  error?: string;
}

 
 
 

export interface ResolvedDependency {
  name: string;
  range?: string;
  satisfiedBy?: string;
  satisfied: boolean;
  reason?: string;
}

export interface LoadedPlugin {
  name: string;
   
  qualifiedName: string;
  root: string;
  manifest: PluginManifest | null;
  manifestPath: string | null;
  version: string | null;
  description: string | null;
  updatedAt: string | null;
   
  scope: PluginScope | null;
  enabled: boolean;
  source: PluginSourceRef;
  components: PluginComponents;
  diagnostics: PluginDiagnostic[];
  tokenEstimate: PluginTokenEstimate;
  userConfigValues: Record<string, PluginUserConfigValue>;
   
  pendingUserConfig: string[];
  dependencies: ResolvedDependency[];
}

export interface PluginSessionSnapshot {
  plugins: LoadedPlugin[];
  skills: PluginSkill[];
  agents: PluginAgent[];
  hooks: PluginHook[];
  mcpServers: PluginMcpServerDef[];
  lspServers: PluginLspServerDef[];
  monitors: PluginMonitorDef[];
  outputStyles: PluginOutputStyle[];
  themes: PluginTheme[];
   
  pathEntries: string[];
  settings: Record<string, unknown>;
  diagnostics: PluginDiagnostic[];
  tokenEstimate: PluginTokenEstimate;
  generatedAt: string;
}






export interface PluginSettingsFile {
  enabledPlugins?: Record<string, boolean>;
  extraKnownMarketplaces?: Record<string, { source: MarketplaceEntrySource }>;
  pluginConfig?: Record<string, Record<string, PluginUserConfigValue>>;
  [key: string]: unknown;
}
