import { mkdir, writeFile, mkdtemp } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import type { StorePlugin } from "./pluginStore";

const repo = "anthropics/claude-plugins-official";
const raw = "https://raw.githubusercontent.com/" + repo + "/";
type BlobEntry = {
  path: string;
  sha: string;
  size: number;
  type: string;
  mode: string;
};
type Entry = { plugin: StorePlugin; files: BlobEntry[] };
let cache: Entry[] = [];
let expires = 0;
let loading: Promise<Entry[]> | undefined;
async function read(url: string) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(12000),
    headers: { "User-Agent": "NeroCode" },
  });
  if (!response.ok) throw Error("GitHub HTTP " + response.status);
  return response;
}
async function refresh() {
  const tree = (await (
    await read(
      "https://api.github.com/repos/" + repo + "/git/trees/main?recursive=1",
    )
  ).json()) as { sha: string; tree: BlobEntry[]; truncated: boolean };
  if (tree.truncated || !/^[a-f0-9]{40}$/.test(tree.sha))
    throw Error("GitHub returned an incomplete catalog");
  const manifest = (await (
    await read(raw + tree.sha + "/.claude-plugin/marketplace.json")
  ).json()) as {
    plugins: {
      name: string;
      source: unknown;
      description: string;
      category?: string;
      author?: { name: string };
    }[];
  };
  const entries: Entry[] = [];
  for (const p of manifest.plugins) {
    if (
      !/^[a-z0-9][a-z0-9-]{1,60}$/.test(p.name) ||
      p.source !== "./plugins/" + p.name
    )
      continue;
    const prefix = "plugins/" + p.name + "/";
    const files = tree.tree
      .filter((f) => f.type !== "tree" && f.path.startsWith(prefix))
      .map((f) => ({ ...f, path: f.path.slice(prefix.length) }));
    if (
      files.length > 60 ||
      files.some(
        (f) =>
          f.mode !== "100644" ||
          f.size > 300000 ||
          (!/^([a-z0-9_-]+\/)*(?:[a-z0-9_-]+\.md|LICENSE(?:\.txt)?)$/i.test(
            f.path,
          ) &&
            f.path !== ".claude-plugin/plugin.json"),
      )
    )
      continue;
    const components = {
      commands: files.filter((f) => /^commands\/[^/]+\.md$/.test(f.path))
        .length,
      skills: files.filter((f) => /^skills\/[^/]+\/SKILL\.md$/.test(f.path))
        .length,
      agents: files.filter((f) => /^agents\/[^/]+\.md$/.test(f.path)).length,
    };
    if (!components.commands && !components.skills) continue;
    const name = "gh-" + p.name;
    entries.push({
      files,
      plugin: {
        name,
        id: name,
        displayName: p.name
          .split("-")
          .map((s) => s[0]?.toUpperCase() + s.slice(1))
          .join(" "),
        version: "1.0." + parseInt(tree.sha.slice(0, 7), 16),
        description: p.description,
        author: p.author?.name || "Anthropic",
        category: p.category || "Development",
        source: "community",
        repo,
        ref: tree.sha,
        subpath: prefix,
        repoUrl:
          "https://github.com/" + repo + "/tree/" + tree.sha + "/" + prefix,
        components,
        installId: name + "@" + name,
      },
    });
  }
  if (!entries.length)
    throw Error("Нет совместимых плагинов в каталоге GitHub");
  cache = entries;
  expires = Date.now() + 120000;
  return cache;
}
export async function community() {
  if (Date.now() < expires) return cache;
  loading ??= refresh().finally(() => {
    loading = undefined;
  });
  return loading;
}
export async function stageCommunity(id: string, base: string) {
  const entry =
    cache.find((e) => e.plugin.name === id) ??
    (await community()).find((e) => e.plugin.name === id);
  if (!entry) throw Error("Unknown GitHub plugin");
  const { plugin, files } = entry;
  await mkdir(base, { recursive: true });
  const root = await mkdtemp(join(base, id + "-"));
  const folder = join(root, id);
  await mkdir(join(root, ".crab-plugin"));
  await mkdir(join(folder, ".crab-plugin"), { recursive: true });
  await Promise.all(
    files
      .filter((f) => f.path !== ".claude-plugin/plugin.json")
      .map(async (f) => {
        const data = Buffer.from(
          await (
            await read(raw + plugin.ref + "/" + plugin.subpath + f.path)
          ).arrayBuffer(),
        );
        const hash = createHash("sha1")
          .update("blob " + data.length + "\0")
          .update(data)
          .digest("hex");
        if (hash !== f.sha) throw Error("GitHub content mismatch");
        const path = join(folder, f.path);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, data);
      }),
  );
  const meta = {
    name: id,
    version: plugin.version,
    description: plugin.description,
  };
  await writeFile(
    join(folder, ".crab-plugin", "plugin.json"),
    JSON.stringify({ ...meta, author: { name: plugin.author } }),
  );
  await writeFile(
    join(root, ".crab-plugin", "marketplace.json"),
    JSON.stringify({ name: id, plugins: [{ ...meta, source: "./" + id }] }),
  );
  return root;
}
