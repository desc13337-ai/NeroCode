import { fileService, type Entry } from "../../services/fileService";

export const dirCache = new Map<string, Entry[]>();
export const cacheListeners = new Set<() => void>();

export function notifyCacheListeners(): void {
  for (const listener of cacheListeners) listener();
}

export function subscribeCache(listener: () => void): () => void {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

export function invalidateDir(path: string): void {
  dirCache.delete(path);
  notifyCacheListeners();
}

export function refreshTree(root: string): void {
  const normalized = root.replace(/[\\/]+$/, "");
  const paths = [...dirCache.keys()].filter(
    (path) =>
      path === normalized ||
      path.startsWith(`${normalized}/`) ||
      path.startsWith(`${normalized}\\`),
  );
  const targets = paths.length > 0 ? paths : [root];
  void Promise.all(
    targets.map(async (path) => {
      const list = await fileService.readDir(path);
      dirCache.set(path, list as Entry[]);
    }),
  ).then(notifyCacheListeners);
}
