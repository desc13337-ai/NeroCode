import { randomBytes } from "node:crypto";

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function randomBase62(length: number): string {
  const bytes = randomBytes(length);
  let value = "";
  for (const byte of bytes) value += BASE62[byte % BASE62.length];
  return value;
}

function protocolId(prefix: "ses" | "msg", source?: string): string {
  const clean = source?.replace(/[^a-zA-Z0-9]/g, "") ?? "";
  return `${prefix}_${(clean + randomBase62(26)).slice(0, 26)}`;
}

export function createOpenCodeHeaders(options?: {
  apiKey?: string;
  sessionId?: string;
  projectId?: string;
}): Record<string, string> {
  return {
    Authorization: `Bearer ${options?.apiKey || "public"}`,
    "User-Agent":
      "opencode/1.18.23 ai-sdk/provider-utils/4.0.23 runtime/bun/1.3.13",
    "x-opencode-client": "cli",
    "x-opencode-project": options?.projectId || "global",
    "x-opencode-session": protocolId("ses", options?.sessionId),
    "x-opencode-request": protocolId("msg"),
  };
}
