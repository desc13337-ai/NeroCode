import { app } from "electron";
import { handleIpc } from "./ipcHelper";
import { readFile, writeFile, rm, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

const savedMessageCounts = new Map<string, number>();


function getChatsDir(): string {
  return join(app.getPath("userData"), "chats");
}

async function ensureChatsDir(): Promise<string> {
  const dir = getChatsDir();
  if (!existsSync(dir)) {
    await mkdir(dir, { recursive: true });
  }
  return dir;
}


export async function saveChatMessages(
  id: string,
  messages: unknown[],
): Promise<boolean> {
  if (!id) return false;
  try {
    const dir = await ensureChatsDir();
    const filePath = join(dir, `${id}.json`);
    const count = Array.isArray(messages) ? messages.length : 0;

    
    
    let existingCount = savedMessageCounts.get(id);
    if (existingCount === undefined && existsSync(filePath)) {
      try {
        const existingContent = await readFile(filePath, "utf8");
        const existingMsgs = JSON.parse(existingContent) as unknown[];
        existingCount = Array.isArray(existingMsgs) ? existingMsgs.length : 0;
        savedMessageCounts.set(id, existingCount);
      } catch {
        existingCount = 0;
      }
    }
    if (existingCount !== undefined && existingCount > count) {
      console.warn(
        `[chats] Prevented truncating chat ${id} on disk (disk has ${existingCount} msgs, save attempt had ${count} msgs)`,
      );
      return true;
    }

    await writeFile(filePath, JSON.stringify(messages), "utf8");
    savedMessageCounts.set(id, count);
    console.log(`[chats] Saved chat ${id} to disk (${count} messages)`);
    return true;
  } catch (error) {
    console.error(`[chats] Failed to save chat ${id}:`, error);
    return false;
  }
}


export async function loadChatMessages(id: string): Promise<unknown[]> {
  if (!id) return [];
  try {
    const dir = getChatsDir();
    const filePath = join(dir, `${id}.json`);
    if (!existsSync(filePath)) {
      return [];
    }
    const content = await readFile(filePath, "utf8");
    const parsed = JSON.parse(content) as unknown[];
    const count = Array.isArray(parsed) ? parsed.length : 0;
    savedMessageCounts.set(id, count);
    console.log(`[chats] Loaded chat ${id} from disk (${count} messages)`);
    return parsed;
  } catch (error) {
    console.error(`[chats] Failed to load chat ${id}:`, error);
    return [];
  }
}


export async function deleteChatMessages(id: string): Promise<boolean> {
  if (!id) return false;
  try {
    const dir = getChatsDir();
    const filePath = join(dir, `${id}.json`);
    savedMessageCounts.delete(id);
    if (existsSync(filePath)) {
      await rm(filePath, { force: true });
      console.log(`[chats] Deleted chat ${id} disk file`);
    }
    return true;
  } catch (error) {
    console.error(`[chats] Failed to delete chat ${id}:`, error);
    return false;
  }
}

export function registerChatsIpc(): void {
  handleIpc("chats:save", async (_e, id: string, messages: unknown[]) => {
    return saveChatMessages(id, messages);
  });

  handleIpc("chats:load", async (_e, id: string) => {
    return loadChatMessages(id);
  });

  handleIpc("chats:delete", async (_e, id: string) => {
    return deleteChatMessages(id);
  });
}
