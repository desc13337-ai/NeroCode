export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export type PluginPermission =
  "agentTools" | "fs" | "terminal" | "network" | "ui";

export interface PluginCommand {
  id: string;
  title: string;
   
  description?: string;
  category?: string;
  icon?: string;
   
  tool?: string;
   
  prompt?: string;
}

export type PluginViewLocation =
  | "sidebar"
  | "titlebar"
  | "editorHeader"
  | "chatPanel"
  | "filesPanel"
  | "searchPanel"
  | "browserPanel"
  | "panel"
  | "statusbar";

export interface PluginView {
  id: string;
  title: string;
  icon?: string;
  entry?: string;
  location?: PluginViewLocation;
}

export interface PluginContributions {
  agentTools?: ToolDef[];
  commands?: PluginCommand[];
  views?: {
    sidebar?: PluginView[];
    titlebar?: PluginView[];
    editorHeader?: PluginView[];
    chatPanel?: PluginView[];
    filesPanel?: PluginView[];
    searchPanel?: PluginView[];
    browserPanel?: PluginView[];
    panel?: PluginView[];
    statusbar?: PluginView[];
  };
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  main?: string;
  icon?: string;
  permissions?: PluginPermission[];
  contributes?: PluginContributions;
}

export type PluginStatus =
  "active" | "disabled" | "error" | "pending_permissions";

export interface PluginState {
  id: string;
  manifest: PluginManifest;
  enabled: boolean;
  grantedPermissions: boolean;
  path: string;
  status: PluginStatus;
  error?: string;
}

export interface MarketplacePlugin {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  source: "crabcode" | "community";
  repoUrl: string;
  stars: number;
  category: string;
  downloads: string;
  permissions: string[];
  suggestions: string[];
  icon?: string;
  createdAt?: string;
}
