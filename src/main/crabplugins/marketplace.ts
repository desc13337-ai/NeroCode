




















import { basename, join } from "node:path";
import type {
  MarketplaceCatalog,
  MarketplaceEntrySource,
  MarketplaceKind,
  MarketplacePluginEntry,
  PluginAuthor,
  PluginDiagnostic,
} from "./types";
import {
  MARKETPLACE_FILE,
  LEGACY_PLUGIN_MANIFEST_DIR,
  PLUGIN_MANIFEST_DIR,
  isKebabCase,
  marketplaceCacheRoot,
  resolveInPlugin,
  toKebabCase,
} from "./paths";
import {
  copyDirectory,
  ensureDir,
  isDirectory,
  isFile,
  readJsonFile,
  removeDirectory,
} from "./fsutil";
import { diagnostic } from "./manifest";
import {
  cloneRepository,
  githubArchiveUrl,
  githubCloneUrl,
  isGitAvailable,
  parseSourceSpec,
  updateRepository,
} from "./git";
import { fetchToBuffer } from "./download";
import { extractZipBuffer } from "./zip";

 
export function parseMarketplaceCatalog(
  raw: unknown,
  sourcePath: string,
): { catalog: MarketplaceCatalog | null; diagnostics: PluginDiagnostic[] } {
  const diagnostics: PluginDiagnostic[] = [];

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    diagnostics.push(
      diagnostic("error", "marketplace.json must contain a JSON object.", sourcePath),
    );
    return { catalog: null, diagnostics };
  }

  const source = raw as Record<string, unknown>;

  if (typeof source.name !== "string" || source.name.trim() === "") {
    diagnostics.push(
      diagnostic("error", 'marketplace.json requires a "name".', sourcePath),
    );
    return { catalog: null, diagnostics };
  }
  const name = source.name.trim();
  if (!isKebabCase(name)) {
    diagnostics.push(
      diagnostic(
        "warning",
        `Marketplace name "${name}" should be kebab-case.`,
        sourcePath,
      ),
    );
  }

  let owner: PluginAuthor | undefined;
  if (source.owner && typeof source.owner === "object" && !Array.isArray(source.owner)) {
    const rawOwner = source.owner as Record<string, unknown>;
    if (typeof rawOwner.name === "string") {
      owner = { name: rawOwner.name };
      if (typeof rawOwner.email === "string") owner.email = rawOwner.email;
      if (typeof rawOwner.url === "string") owner.url = rawOwner.url;
    }
  } else if (typeof source.owner === "string") {
    owner = { name: source.owner };
  }

  if (!Array.isArray(source.plugins)) {
    diagnostics.push(
      diagnostic(
        "error",
        'marketplace.json requires a "plugins" array.',
        sourcePath,
      ),
    );
    return { catalog: null, diagnostics };
  }

  const plugins: MarketplacePluginEntry[] = [];
  const seen = new Set<string>();

  for (const rawEntry of source.plugins) {
    if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
      diagnostics.push(
        diagnostic("error", "Each plugin entry must be an object.", sourcePath),
      );
      continue;
    }
    const entry = rawEntry as Record<string, unknown>;
    if (typeof entry.name !== "string" || entry.name.trim() === "") {
      diagnostics.push(
        diagnostic("error", 'Each plugin entry requires a "name".', sourcePath),
      );
      continue;
    }
    const entryName = entry.name.trim();
    if (seen.has(entryName)) {
      diagnostics.push(
        diagnostic(
          "warning",
          `Duplicate marketplace entry "${entryName}" was skipped.`,
          sourcePath,
        ),
      );
      continue;
    }
    seen.add(entryName);

    const parsedEntry: MarketplacePluginEntry = { name: entryName };

    if (typeof entry.source === "string") parsedEntry.source = entry.source;
    else if (entry.source && typeof entry.source === "object" && !Array.isArray(entry.source)) {
      parsedEntry.source = entry.source as MarketplaceEntrySource;
    }
    

    for (const field of [
      "description",
      "version",
      "category",
      "homepage",
      "license",
    ] as const) {
      const value = entry[field];
      if (typeof value === "string") parsedEntry[field] = value;
    }
    if (
      Array.isArray(entry.keywords) &&
      entry.keywords.every((keyword) => typeof keyword === "string")
    ) {
      parsedEntry.keywords = entry.keywords as string[];
    }
    if (typeof entry.strict === "boolean") parsedEntry.strict = entry.strict;
    if (typeof entry.author === "string") parsedEntry.author = entry.author;
    else if (entry.author && typeof entry.author === "object" && !Array.isArray(entry.author)) {
      const rawAuthor = entry.author as Record<string, unknown>;
      if (typeof rawAuthor.name === "string") {
        parsedEntry.author = { name: rawAuthor.name };
      }
    }

    plugins.push(parsedEntry);
  }

  const catalog: MarketplaceCatalog = { name, plugins };
  if (owner) catalog.owner = owner;
  if (source.metadata && typeof source.metadata === "object" && !Array.isArray(source.metadata)) {
    catalog.metadata = source.metadata as Record<string, unknown>;
  }

  return { catalog, diagnostics };
}

 
export async function readMarketplaceCatalog(localPath: string): Promise<{
  catalog: MarketplaceCatalog | null;
  catalogPath: string | null;
  diagnostics: PluginDiagnostic[];
}> {
  const candidates = [
    join(localPath, PLUGIN_MANIFEST_DIR, MARKETPLACE_FILE),
    join(localPath, LEGACY_PLUGIN_MANIFEST_DIR, MARKETPLACE_FILE),
    join(localPath, MARKETPLACE_FILE),
  ];

  for (const candidate of candidates) {
    if (!(await isFile(candidate))) continue;
    const read = await readJsonFile<unknown>(candidate);
    if (read.value === null) {
      return {
        catalog: null,
        catalogPath: candidate,
        diagnostics: [
          diagnostic("error", `Could not read marketplace.json: ${read.error}`, candidate),
        ],
      };
    }
    const parsed = parseMarketplaceCatalog(read.value, candidate);
    if (candidate === join(localPath, MARKETPLACE_FILE)) {
      parsed.diagnostics.push(
        diagnostic(
          "warning",
          `marketplace.json should live in ${PLUGIN_MANIFEST_DIR}/.`,
          candidate,
        ),
      );
    }
    return {
      catalog: parsed.catalog,
      catalogPath: candidate,
      diagnostics: parsed.diagnostics,
    };
  }

  return {
    catalog: null,
    catalogPath: null,
    diagnostics: [
      diagnostic(
        "error",
        `No ${PLUGIN_MANIFEST_DIR}/${MARKETPLACE_FILE} found in ${localPath}.`,
        localPath,
      ),
    ],
  };
}

 
export function slugForSpec(spec: string): string {
  const cleaned = spec
    .replace(/^https?:\/\//i, "")
    .replace(/^git@/, "")
    .replace(/\.git$/i, "")
    .replace(/[^\w.@/-]/g, "-")
    .replace(/[/:]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  const slug = toKebabCase(cleaned) || "marketplace";
  return slug.slice(0, 80);
}

export interface MaterializedSource {
  ok: boolean;
  localPath: string | null;
  kind: MarketplaceKind;
   
  external: boolean;
  error?: string;
}








export async function materializeSource(
  spec: string,
  options: { targetDir?: string; refresh?: boolean; baseDir?: string } = {},
): Promise<MaterializedSource> {
  const parsed = parseSourceSpec(spec, options.baseDir);
  if (!parsed) {
    return {
      ok: false,
      localPath: null,
      kind: "local",
      external: false,
      error: `Could not understand the source "${spec}". Use owner/repo, a git URL, a zip URL or a local path.`,
    };
  }

  if (parsed.kind === "local") {
    const path = parsed.path ?? "";
    if (!(await isDirectory(path))) {
      return {
        ok: false,
        localPath: null,
        kind: "local",
        external: true,
        error: `Local source "${path}" is not a directory.`,
      };
    }
    return { ok: true, localPath: path, kind: "local", external: true };
  }

  const target =
    options.targetDir ?? join(marketplaceCacheRoot(), slugForSpec(spec));

  if (parsed.kind === "url") {
    if (options.refresh) await removeDirectory(target);
    if (!(await isDirectory(target))) {
      const download = await fetchToBuffer(parsed.url ?? "");
      if (!download.ok) {
        return {
          ok: false,
          localPath: null,
          kind: "url",
          external: false,
          error: download.error ?? "Download failed.",
        };
      }
      await ensureDir(target);
      try {
        await extractZipBuffer(download.body, target, { stripSingleRoot: true });
      } catch (error) {
        await removeDirectory(target);
        return {
          ok: false,
          localPath: null,
          kind: "url",
          external: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }
    return { ok: true, localPath: target, kind: "url", external: false };
  }

  
  const url =
    parsed.url ?? (parsed.repo ? githubCloneUrl(parsed.repo) : undefined);
  if (!url) {
    return {
      ok: false,
      localPath: null,
      kind: parsed.kind,
      external: false,
      error: `Source "${spec}" has no usable URL.`,
    };
  }

  const existing = await isDirectory(join(target, ".git"));
  if (existing && !options.refresh) {
    return { ok: true, localPath: target, kind: parsed.kind, external: false };
  }
  if (existing && options.refresh) {
    const updated = await updateRepository(target);
    if (updated.ok) {
      return { ok: true, localPath: target, kind: parsed.kind, external: false };
    }
    await removeDirectory(target);
  }

  if (await isGitAvailable()) {
    await removeDirectory(target);
    await ensureDir(marketplaceCacheRoot());
    const cloned = await cloneRepository(url, target, parsed.ref);
    if (cloned.ok) {
      return { ok: true, localPath: target, kind: parsed.kind, external: false };
    }
    if (parsed.kind !== "github" || !parsed.repo) {
      return {
        ok: false,
        localPath: null,
        kind: parsed.kind,
        external: false,
        error:
          cloned.error ??
          cloned.stderr.trim() ??
          "git clone failed.",
      };
    }
  }

  
  if (parsed.kind === "github" && parsed.repo) {
    const archive = await fetchToBuffer(
      githubArchiveUrl(parsed.repo, parsed.ref ?? "HEAD"),
    );
    if (!archive.ok) {
      return {
        ok: false,
        localPath: null,
        kind: "github",
        external: false,
        error:
          archive.error ??
          "Could not download the repository archive. Install git and try again.",
      };
    }
    await removeDirectory(target);
    await ensureDir(target);
    try {
      await extractZipBuffer(archive.body, target, { stripSingleRoot: true });
    } catch (error) {
      await removeDirectory(target);
      return {
        ok: false,
        localPath: null,
        kind: "github",
        external: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
    return { ok: true, localPath: target, kind: "github", external: false };
  }

  return {
    ok: false
    ,
    localPath: null,
    kind: parsed.kind,
    external: false,
    error: "git is required for this source but was not found on PATH.",
  };
}

 
export function describeEntrySource(
  entry: MarketplacePluginEntry,
): { spec: string; subpath: string | null; relative: boolean } {
  const source = entry.source ?? `./${entry.name}`;

  if (typeof source === "string") {
    
    if (source.startsWith("./") || source.startsWith("../")) {
      return { spec: source, subpath: source, relative: true };
    }
    return { spec: source, subpath: null, relative: false };
  }

  switch (source.source) {
    case "github":
      return {
        spec: source.ref ? `${source.repo}@${source.ref}` : source.repo,
        subpath: source.path ?? null,
        relative: false,
      };
    case "git":
      return {
        spec: source.url,
        subpath: source.path ?? null,
        relative: false,
      };
    case "url":
      return { spec: source.url, subpath: null, relative: false };
    case "local":
      return {
        spec: source.path,
        subpath: null,
        relative: source.path.startsWith("."),
      };
    default:
      return { spec: `./${entry.name}`, subpath: `./${entry.name}`, relative: true };
  }
}

export interface MaterializedPlugin {
  ok: boolean;
  pluginRoot: string | null;
  error?: string;
}







export async function materializePlugin(args: {
  entry: MarketplacePluginEntry;
  marketplaceName: string;
  marketplacePath: string;
  destination: string;
  refresh?: boolean;
}): Promise<MaterializedPlugin> {
  const { entry, marketplacePath, destination } = args;
  const described = describeEntrySource(entry);

  if (args.refresh) await removeDirectory(destination);

  
  if (described.relative) {
    const resolved = resolveInPlugin(marketplacePath, described.subpath ?? ".");
    if (resolved === null) {
      return {
        ok: false,
        pluginRoot: null,
        error: `Entry "${entry.name}" points outside its marketplace directory.`,
      };
    }
    if (!(await isDirectory(resolved))) {
      return {
        ok: false,
        pluginRoot: null,
        error: `Entry "${entry.name}" points to "${described.subpath}", which does not exist in the marketplace.`,
      };
    }
    await removeDirectory(destination);
    await copyDirectory(resolved, destination);
    return { ok: true, pluginRoot: destination };
  }

  
  const staging = `${destination}.staging`;
  await removeDirectory(staging);
  const source = await materializeSource(described.spec, {
    targetDir: staging,
    refresh: true,
    baseDir: marketplacePath,
  });
  if (!source.ok || !source.localPath) {
    await removeDirectory(staging);
    return { ok: false, pluginRoot: null, error: source.error };
  }

  const root = described.subpath
    ? resolveInPlugin(source.localPath, described.subpath)
    : source.localPath;
  if (root === null || !(await isDirectory(root))) {
    if (!source.external) await removeDirectory(staging);
    return {
      ok: false,
      pluginRoot: null,
      error: `Could not find "${described.subpath ?? "."}" inside ${described.spec}.`,
    };
  }

  await removeDirectory(destination);
  await copyDirectory(root, destination);
  if (!source.external) await removeDirectory(staging);
  return { ok: true, pluginRoot: destination };
}

 
export function findCatalogEntry(
  catalog: MarketplaceCatalog | null | undefined,
  pluginName: string,
): MarketplacePluginEntry | null {
  if (!catalog) return null;
  return (
    catalog.plugins.find((entry) => entry.name === pluginName) ??
    catalog.plugins.find(
      (entry) => entry.name.toLowerCase() === pluginName.toLowerCase(),
    ) ??
    null
  );
}

 
export function fallbackMarketplaceName(spec: string): string {
  const parsed = parseSourceSpec(spec);
  if (parsed?.repo) return toKebabCase(parsed.repo.split("/")[1] ?? parsed.repo);
  if (parsed?.path) return toKebabCase(basename(parsed.path));
  return slugForSpec(spec);
}
