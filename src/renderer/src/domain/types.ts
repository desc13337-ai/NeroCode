import type { Lang } from "../i18n/translations";
import type { ContextUsageSnapshot } from "../../../shared/contextUsage.ts";

export type ID = string;

export type MessageRole = "user" | "assistant";

export type AgentPlanStatus = "pending" | "in_progress" | "completed";

export interface AgentPlanItem {
  id: string;
  label: string;
  status: AgentPlanStatus;
}

export interface Attachment {
  id: ID;
  name: string;
  mimeType: string;
  dataUrl: string;
  path?: string;
}

export interface ToolDiffMeta {
  path: string;
  added: number;
  removed: number;
  diff: string;
  before?: string;
  after?: string;
  existed?: boolean;
}

export interface ToolCall {
   
  id: ID;
  name: string;
  input: Record<string, unknown>;
  status: "running" | "done" | "confirm-pending" | "confirm-resolved";
  result?: string;
  meta?: ToolDiffMeta;
  command?: string;
  mutated?: boolean;
  image?: string;
  confirmId?: string;
  confirmTarget?: string;
  confirmAllowed?: boolean;
   
  activityLanguage?: Lang;
   
  memoryHit?: boolean;
}

export interface FileChange {
  path: string;
  added: number;
  removed: number;
  diff: string;
  updatedAt: number;
  before: string;
  existed: boolean;
}

export type MessageSegment =
  { kind: "text"; text: string } | { kind: "tool"; tool: ToolCall };

export interface ChatMessage {
  id: ID;
  role: MessageRole;
  content: string;
   
  agentContent?: string;
  createdAt: number;
  attachments?: Attachment[];
  streaming?: boolean;
  error?: string;
  durationMs?: number;
  tokens?: number;
  toolCalls?: ToolCall[];
  segments?: MessageSegment[];
   
  progressContent?: string;
  reasoningContent?: string;
  reasoning_content?: string;
  planItems?: AgentPlanItem[];
}

export interface Conversation {
  chatTools?:import("../../../shared/chatTools").ChatTools;
  closed?: boolean;
  manualTitle?: boolean;
  id: ID;
  title: string;
  repositoryId: ID | null;
   
  repositoryPath?: string | null;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
   
  contextUsage?: ContextUsageSnapshot;
}

export interface Repository {
  id: ID;
  name: string;
  path: string | null;
  conversationIds: ID[];
  pinned?: boolean;
  source?: "folder" | "github" | "ssh";
}

export interface AgentSettings {
  baseUrl: string;
  model: string;
  hasKey: boolean;
}

export interface AgentSessionSnapshot {
  conversations: Record<ID, Conversation>;
  repositoryConversationIds: Record<ID, ID[]>;
  activeConversationId: ID | null;
}

export type View = "chat" | "settings";
