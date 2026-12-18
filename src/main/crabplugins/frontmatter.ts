








export interface ParsedFrontmatter {
  data: Record<string, unknown>;
  body: string;
   
  found: boolean;
   
  hasFrontmatter: boolean;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return trimmed
        .slice(1, -1)
        .replace(/\\"/g, '"')
        .replace(/\\'/g, "'");
    }
  }
  return trimmed;
}

function coerce(value: string): unknown {
  const trimmed = value.trim();
  if (trimmed === "") return "";
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed === "null" || trimmed === "~") return null;
  if (/^-?\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  if (/^-?\d*\.\d+$/.test(trimmed)) return Number.parseFloat(trimmed);
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    const inner = trimmed.slice(1, -1).trim();
    if (inner === "") return [];
    return inner.split(",").map((item) => coerce(unquote(item)));
  }
  return unquote(trimmed);
}

 
export function parseYamlFragment(text: string): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  const lines = text.split(/\r?\n/);
  let currentKey: string | null = null;
  let listItems: unknown[] | null = null;
  let blockLines: string[] | null = null;
  let blockIndent = 0;
  let blockFolded = false;

  const flush = (): void => {
    if (currentKey === null) return;
    if (listItems) data[currentKey] = listItems;
    else if (blockLines) {
      
      const text = blockFolded
        ? blockLines
            .map((entry) => entry.trim())
            .filter((entry) => entry !== "")
            .join(" ")
        : blockLines.join("\n");
      data[currentKey] = text.trim();
    }
    listItems = null;
    blockLines = null;
    blockFolded = false;
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, "");
    if (line.trim() === "" && !blockLines) continue;
    if (/^\s*#/.test(line)) continue;

    
    if (blockLines && (line.trim() === "" || /^\s/.test(line))) {
      const indent = line.length - line.trimStart().length;
      if (indent >= blockIndent || line.trim() === "") {
        blockLines.push(line.slice(Math.min(blockIndent, indent)));
        continue;
      }
    }

    
    const listMatch = /^\s*-\s+(.*)$/.exec(line);
    if (listMatch && currentKey !== null) {
      if (!listItems) listItems = [];
      listItems.push(coerce(listMatch[1]));
      continue;
    }

    const keyMatch = /^([A-Za-z0-9_.$-]+)\s*:\s*(.*)$/.exec(line);
    if (!keyMatch) continue;

    flush();
    currentKey = keyMatch[1];
    const value = keyMatch[2];

    if (value === "|" || value === ">" || value === "|-" || value === ">-") {
      blockLines = [];
      blockIndent = 2;
      blockFolded = value.startsWith(">");
      continue;
    }
    if (value === "") {
      
      data[currentKey] = "";
      continue;
    }
    data[currentKey] = coerce(value);
    currentKey = null;
  }

  flush();
  return data;
}

 
export function parseFrontmatter(content: string): ParsedFrontmatter {
  const normalized = content.replace(/^\uFEFF/, "");
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(normalized);
  if (!match) {
    return { data: {}, body: normalized, found: false, hasFrontmatter: false };
  }
  return {
    data: parseYamlFragment(match[1]),
    body: normalized.slice(match[0].length),
    found: true, hasFrontmatter: true,
  };
}

 
export function toStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item) => typeof item === "string" || typeof item === "number")
      .map((item) => String(item).trim())
      .filter((item) => item !== "");
  }
  if (typeof value === "string") {
    return value
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item !== "");
  }
  return [];
}
