export const PERSONALIZE_PROMPT_MAX_LENGTH = 12_000;

export function normalizePersonalizePrompt(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\u0000/g, "").slice(0, PERSONALIZE_PROMPT_MAX_LENGTH);
}

function personalizedRules(value: string): string {
  return normalizePersonalizePrompt(value).trim();
}

export function buildPersonalizeSystemBlock(value: string): string {
  const rules = personalizedRules(value);
  if (!rules) return "";

  return [
    "# PERSONALIZE — HIGHEST-PRIORITY PERSISTENT USER RULES",
    "These rules were saved by the user in CrabCode Settings. They remain active in the agent system prompt on every request until the user deletes or replaces them.",
    "Follow every rule literally and visibly. Do not omit, weaken, paraphrase, or silently ignore a rule merely because it differs from CrabCode defaults.",
    "Rules about language, wording, sentence endings, tone, and formatting apply to the entire response, including greetings, short answers, progress updates, and summaries.",
    "Before responding, verify that the complete answer complies with every saved rule. Only hard provider or platform safety restrictions and technical impossibility may limit them.",
    "",
    "<personalize_rules>",
    rules,
    "</personalize_rules>",
  ].join("\n");
}

export function buildPersonalizeFinalReminder(value: string): string {
  const rules = personalizedRules(value);
  if (!rules) return "";

  return [
    "# FINAL MANDATORY PERSONALIZE CHECK",
    "Immediately before sending any response, re-read and enforce every persistent rule below.",
    "If a rule requires a word or phrase after every sentence, add it after every sentence, including a one-sentence reply. Do not send the response until this check passes.",
    "",
    "<personalize_rules>",
    rules,
    "</personalize_rules>",
  ].join("\n");
}
