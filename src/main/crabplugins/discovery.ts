













import { basename, dirname, join, relative, sep } from "node:path";
import type {
  AgentFrontmatter,
  PluginAgent,
  PluginDiagnostic,
  PluginManifest,
  PluginOutputStyle,
  PluginSkill,
  PluginTheme,
  SkillFrontmatter,
} from "./types";
import { SKILL_FILE, diagnostic, qualifyComponentName } from "./paths";
import {
  isDirectory,
  isFile,
  listFiles,
  listFilesRecursive,
  readJsonFile,
  readTextFile,
} from "./fsutil";
import { parseFrontmatter, toStringList } from "./frontmatter";
import { estimateSkillCatalogTokens, estimateTokens } from "./tokens";
import { resolveComponentPaths } from "./manifest";

 
export const MAX_SKILL_DEPTH = 4;
export const MAX_COMMAND_DEPTH = 4;

export interface SkillDiscovery {
  skills: PluginSkill[];
  diagnostics: PluginDiagnostic[];
}

export interface AgentDiscovery {
  agents: PluginAgent[];
  diagnostics: PluginDiagnostic[];
}

export interface OutputStyleDiscovery {
  outputStyles: PluginOutputStyle[];
  diagnostics: PluginDiagnostic[];
}

export interface ThemeDiscovery {
  themes: PluginTheme[];
  diagnostics: PluginDiagnostic[];
}

 
function fallbackDescription(body: string): string {
  const lines = body.split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    return trimmed.slice(0, 300);
  }
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("#")) return trimmed.replace(/^#+\s*/, "").slice(0, 300);
  }
  return "";
}

 
async function supportingFilesFor(dir: string, skillFile: string): Promise<string[]> {
  const files = await listFilesRecursive(dir, undefined, 3);
  return files.filter((file) => file !== skillFile);
}

function relativeSegments(root: string, file: string): string[] {
  const rel = relative(root, file);
  return rel.split(sep).filter((part) => part !== "" && part !== ".");
}

async function readSkillFile(
  file: string,
  pluginName: string,
  nameSegments: string[],
  origin: PluginSkill["origin"],
  diagnostics: PluginDiagnostic[],
): Promise<PluginSkill | null> {
  const text = await readTextFile(file);
  if (text === null) {
    diagnostics.push(diagnostic("warning", "Could not read this file.", file));
    return null;
  }

  const parsed = parseFrontmatter(text);
  const frontmatter = parsed.data as SkillFrontmatter;
  const declaredName =
    typeof frontmatter.name === "string" && frontmatter.name.trim() !== ""
      ? frontmatter.name.trim()
      : null;
  const segments = declaredName ? [declaredName] : nameSegments;
  const localName = segments.join(":");
  const description =
    typeof frontmatter.description === "string" && frontmatter.description.trim() !== ""
      ? frontmatter.description.trim()
      : fallbackDescription(parsed.body);

  if (description === "") {
    diagnostics.push(
      diagnostic(
        "warning",
        `"${localName}" has no description, so the model cannot tell when to use it.`,
        file,
      ),
    );
  }

  const dir = dirname(file);
  const allowedTools = toStringList(
    frontmatter["allowed-tools"] ?? frontmatter.tools ?? frontmatter.allowedTools,
  );

  return {
    qualifiedName: qualifyComponentName(pluginName, [], localName),
    name: localName,
    pluginName,
    description,
    filePath: file,
    dir,
    body: parsed.body,
    frontmatter,
    origin,
    supportingFiles: origin === "commands" ? [] : await supportingFilesFor(dir, file),
    
    modelInvocable: frontmatter["disable-model-invocation"] !== true,
    tokenEstimate: estimateSkillCatalogTokens(localName, description),
    argumentHint:
      typeof frontmatter["argument-hint"] === "string"
        ? frontmatter["argument-hint"]
        : undefined,
    allowedTools: allowedTools.length > 0 ? allowedTools : undefined,
    model: typeof frontmatter.model === "string" ? frontmatter.model : undefined,
  };
}





export async function discoverSkills(
  root: string,
  manifest: PluginManifest | null,
  pluginName: string,
): Promise<SkillDiscovery> {
  const diagnostics: PluginDiagnostic[] = [];
  const skills: PluginSkill[] = [];
  const seen = new Map<string, string>();

  const remember = (skill: PluginSkill): void => {
    const previous = seen.get(skill.name);
    if (previous) {
      diagnostics.push(
        diagnostic(
          "warning",
          `Duplicate name "${skill.name}"; ${previous} is used and this file is ignored.`,
          skill.filePath,
        ),
      );
      return;
    }
    seen.set(skill.name, skill.filePath);
    skills.push(skill);
  };

  
  const rootSkillFile = join(root, SKILL_FILE);
  if (await isFile(rootSkillFile)) {
    const skill = await readSkillFile(
      rootSkillFile,
      pluginName,
      [basename(root)],
      "root",
      diagnostics,
    );
    if (skill) remember(skill);
  }

  const skillDirs = resolveComponentPaths(root, manifest, "skills");
  diagnostics.push(...skillDirs.diagnostics);
  for (const dir of skillDirs.paths) {
    if (!(await isDirectory(dir))) continue;
    const files = await listFilesRecursive(dir, ".md", MAX_SKILL_DEPTH);
    for (const file of files) {
      if (basename(file) !== SKILL_FILE) continue;
      const segments = relativeSegments(dir, dirname(file));
      const skill = await readSkillFile(
        file,
        pluginName,
        segments.length > 0 ? segments : [basename(dir)],
        "skills",
        diagnostics,
      );
      if (skill) remember(skill);
    }
  }

  const commandDirs = resolveComponentPaths(root, manifest, "commands");
  diagnostics.push(...commandDirs.diagnostics);
  for (const dir of commandDirs.paths) {
    if (!(await isDirectory(dir))) continue;
    const files = await listFilesRecursive(dir, ".md", MAX_COMMAND_DEPTH);
    for (const file of files) {
      const segments = relativeSegments(dir, file);
      segments[segments.length - 1] = basename(file, ".md");
      const skill = await readSkillFile(file, pluginName, segments, "commands", diagnostics);
      if (skill) remember(skill);
    }
  }

  return { skills, diagnostics };
}

 
export async function discoverAgents(
  root: string,
  manifest: PluginManifest | null,
  pluginName: string,
): Promise<AgentDiscovery> {
  const resolved = resolveComponentPaths(root, manifest, "agents");
  const diagnostics = [...resolved.diagnostics];
  const agents: PluginAgent[] = [];
  const seen = new Set<string>();

  for (const dir of resolved.paths) {
    if (!(await isDirectory(dir))) continue;
    for (const file of await listFilesRecursive(dir, ".md", 2)) {
      const text = await readTextFile(file);
      if (text === null) continue;
      const parsed = parseFrontmatter(text);
      const frontmatter = parsed.data as AgentFrontmatter;
      const name =
        typeof frontmatter.name === "string" && frontmatter.name.trim() !== ""
          ? frontmatter.name.trim()
          : basename(file, ".md");
      if (seen.has(name)) {
        diagnostics.push(
          diagnostic("warning", `Duplicate agent "${name}" was ignored.`, file),
        );
        continue;
      }
      seen.add(name);

      const description =
        typeof frontmatter.description === "string"
          ? frontmatter.description.trim()
          : fallbackDescription(parsed.body);
      if (description === "") {
        diagnostics.push(
          diagnostic(
            "warning",
            `Agent "${name}" has no description, so it will never be delegated to.`,
            file,
          ),
        );
      }

      agents.push({
        qualifiedName: qualifyComponentName(pluginName, [], name),
        name,
        pluginName,
        description,
        filePath: file,
        prompt: parsed.body,
        tools: toStringList(frontmatter.tools ?? frontmatter["allowed-tools"]),
        model: typeof frontmatter.model === "string" ? frontmatter.model : undefined,
        frontmatter,
        tokenEstimate: estimateSkillCatalogTokens(name, description),
      });
    }
  }

  return { agents, diagnostics };
}

 
export async function discoverOutputStyles(
  root: string,
  manifest: PluginManifest | null,
  pluginName: string,
): Promise<OutputStyleDiscovery> {
  const resolved = resolveComponentPaths(root, manifest, "outputStyles");
  const diagnostics = [...resolved.diagnostics];
  const outputStyles: PluginOutputStyle[] = [];

  for (const dir of resolved.paths) {
    if (!(await isDirectory(dir))) continue;
    for (const entry of await listFiles(dir, ".md")) {
      const file = join(dir, entry);
      const text = await readTextFile(file);
      if (text === null) continue;
      const parsed = parseFrontmatter(text);
      const data = parsed.data as { name?: string; description?: string };
      const name =
        typeof data.name === "string" && data.name.trim() !== ""
          ? data.name.trim()
          : basename(file, ".md");
      outputStyles.push({
        qualifiedName: qualifyComponentName(pluginName, [], name),
        name,
        pluginName,
        description:
          typeof data.description === "string"
            ? data.description.trim()
            : fallbackDescription(parsed.body),
        prompt: parsed.body,
        filePath: file,
        tokenEstimate: estimateTokens(parsed.body),
      });
    }
  }

  return { outputStyles, diagnostics };
}

 
export async function discoverThemes(
  root: string,
  manifest: PluginManifest | null,
  pluginName: string,
): Promise<ThemeDiscovery> {
  const resolved = resolveComponentPaths(root, manifest, "themes");
  const diagnostics = [...resolved.diagnostics];
  const themes: PluginTheme[] = [];

  for (const dir of resolved.paths) {
    if (!(await isDirectory(dir))) continue;
    for (const entry of await listFiles(dir, ".json")) {
      const file = join(dir, entry);
      const read = await readJsonFile<Record<string, unknown>>(file);
      if (read.error || !read.data) {
        if (read.error) {
          diagnostics.push(diagnostic("warning", `Theme is not valid JSON: ${read.error}`, file));
        }
        continue;
      }
      const declared = read.data.name;
      const name =
        typeof declared === "string" && declared.trim() !== ""
          ? declared.trim()
          : basename(file, ".json");
      themes.push({
        qualifiedName: qualifyComponentName(pluginName, [], name),
        name,
        pluginName,
        filePath: file,
        data: read.data,
      });
    }
  }

  return { themes, diagnostics };
}
