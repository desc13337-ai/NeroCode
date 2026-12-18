export interface OpenCodeFreeModelDefinition {
  id: string;
  label: string;
  contextWindow: number;
}

/**
 * Public OpenCode models that use the OpenAI-compatible chat endpoint.
 * Keep this list conservative: models using /responses or /messages cannot be
 * sent through CrabCode's chat-completions transport.
 */
export const OPENCODE_FREE_MODELS = [
  { id: "hy3-free", label: "Hy3 Free", contextWindow: 262_144 },
] as const satisfies readonly OpenCodeFreeModelDefinition[];

export const OPENCODE_FREE_MODEL_IDS = OPENCODE_FREE_MODELS.map(
  (model) => model.id,
);
