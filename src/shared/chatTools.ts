/** Per-conversation exclusions from globally available capabilities. */
export interface ChatTools {
  web?: boolean;
  skills?: string[];
  plugins?: string[];
  mcp?: string[];
}
