import type { LoadedPlugin, PluginSkill } from "./types";

export type PluginInstructionKind = "command" | "skill";

 
export type PluginInstructionSource = Pick<
  LoadedPlugin,
  "name" | "qualifiedName" | "enabled" | "root"
> & {
  components: Pick<LoadedPlugin["components"], "skills">;
};

export interface PluginInstructionMatch {
  plugin: PluginInstructionSource;
  instruction: PluginSkill;
  kind: PluginInstructionKind;
}

export interface PluginInstructionResolution {
  match: PluginInstructionMatch | null;
   
  candidates: PluginInstructionMatch[];
  reason: "matched" | "ambiguous" | "not_found";
}

export interface ParsedPluginInvocation {
  query: string;
  arguments: string;
}

 
export function parsePluginInvocation(input: string): ParsedPluginInvocation | null {
  const trimmed = input.trim();
  const match = /^\/([^\s]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (!match) return null;
  return { query: match[1], arguments: match[2] ?? "" };
}

function normalizedName(value: string): string {
  return value
    .trim()
    .replace(/^\/+/, "")
    .toLowerCase()
    .replace(/[./]+/g, ":")
    .replace(/:+/g, ":")
    .replace(/^:+|:+$/g, "");
}

function itemKind(item: PluginSkill): PluginInstructionKind {
  return item.origin === "commands" ? "command" : "skill";
}

function uniqueMatches(matches: PluginInstructionMatch[]): PluginInstructionMatch[] {
  const seen = new Set<string>();
  return matches.filter((match) => {
    const key = [
      match.plugin.qualifiedName,
      match.plugin.root,
      match.instruction.filePath,
      match.kind,
    ].join("\u0000");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}






export function resolvePluginInstruction(
  plugins: PluginInstructionSource[],
  query: string,
  kind: PluginInstructionKind,
): PluginInstructionResolution {
  const target = normalizedName(query);
  if (!target) return { match: null, candidates: [], reason: "not_found" };

  const available: PluginInstructionMatch[] = [];
  for (const plugin of plugins) {
    if (!plugin.enabled) continue;
    for (const instruction of plugin.components.skills) {
      const actualKind = itemKind(instruction);
      if (actualKind !== kind) continue;
      available.push({ plugin, instruction, kind: actualKind });
    }
  }

  const select = (
    aliases: (candidate: PluginInstructionMatch) => string[],
  ): PluginInstructionResolution | null => {
    const candidates = uniqueMatches(
      available.filter((candidate) =>
        aliases(candidate).some((alias) => normalizedName(alias) === target),
      ),
    );
    if (candidates.length === 0) return null;
    if (candidates.length === 1) {
      return { match: candidates[0], candidates, reason: "matched" };
    }
    return { match: null, candidates, reason: "ambiguous" };
  };

  
  const marketplaceQualified = select((candidate) => [
    `${candidate.plugin.qualifiedName}:${candidate.instruction.name}`,
  ]);
  if (marketplaceQualified) return marketplaceQualified;

  
  const canonical = select((candidate) => [
    candidate.instruction.qualifiedName,
    `${candidate.plugin.name}:${candidate.instruction.name}`,
  ]);
  if (canonical) return canonical;

  
  const local = select((candidate) => [candidate.instruction.name]);
  if (local) return local;

  return { match: null, candidates: [], reason: "not_found" };
}





export function findPluginInstruction(
  plugins: PluginInstructionSource[],
  query: string,
  kind: PluginInstructionKind,
): PluginInstructionMatch | null {
  return resolvePluginInstruction(plugins, query, kind).match;
}


 
export function splitPluginCommandArguments(input: string): string[] {
  const values: string[] = [];
  const pattern = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(input)) !== null) {
    const value = match[1] ?? match[2] ?? match[3] ?? "";
    values.push(value.replace(/\\([\\"'])/g, "$1"));
  }
  return values;
}





export function renderPluginInstruction(
  matchOrInstruction: PluginInstructionMatch | PluginSkill,
  rawArguments = "",
  pluginRoot?: string,
): string {
  const isMatch = "instruction" in matchOrInstruction;
  const instruction: PluginSkill = isMatch
    ? matchOrInstruction.instruction
    : matchOrInstruction;
  const root = isMatch ? matchOrInstruction.plugin.root : (pluginRoot ?? "");
  const trimmedArguments = rawArguments.trim();
  const args = splitPluginCommandArguments(rawArguments);
  return instruction.body
    .replace(
      /\$\{?(?:CRAB|CLAUDE)_PLUGIN_ROOT\}?/g,
      root.replace(/\\/g, "/"),
    )
    .replace(/\$ARGUMENTS\b/g, trimmedArguments)
    .replace(/\$(\d+)\b/g, (_placeholder: string, index: string) => {
      const position = Number(index) - 1;
      return position >= 0 ? (args[position] ?? "") : "";
    })
    .trim();
}
