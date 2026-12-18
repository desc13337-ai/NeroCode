







export interface SemVer {
  major: number;
  minor: number;
  patch: number;
  prerelease: string;
  build: string;
}

const VERSION_PATTERN =
  /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;

export function parseVersion(value: string): SemVer | null {
  const match = VERSION_PATTERN.exec(value.trim());
  if (!match) return null;
  return {
    major: Number.parseInt(match[1], 10),
    minor: match[2] ? Number.parseInt(match[2], 10) : 0,
    patch: match[3] ? Number.parseInt(match[3], 10) : 0,
    prerelease: match[4] ?? "",
    build: match[5] ?? "",
  };
}

export function isValidVersion(value: string): boolean {
  return /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(value.trim());
}

function comparePrerelease(a: string, b: string): number {
  if (a === b) return 0;
  
  if (a === "") return 1;
  if (b === "") return -1;
  const left = a.split(".");
  const right = b.split(".");
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const one = left[index];
    const two = right[index];
    if (one === undefined) return -1;
    if (two === undefined) return 1;
    const oneNumeric = /^\d+$/.test(one);
    const twoNumeric = /^\d+$/.test(two);
    if (oneNumeric && twoNumeric) {
      const diff = Number.parseInt(one, 10) - Number.parseInt(two, 10);
      if (diff !== 0) return diff < 0 ? -1 : 1;
      continue;
    }
    if (oneNumeric) return -1;
    if (twoNumeric) return 1;
    if (one !== two) return one < two ? -1 : 1;
  }
  return 0;
}

export function compareVersions(a: SemVer, b: SemVer): number {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  return comparePrerelease(a.prerelease, b.prerelease);
}

 
export function compareVersionStrings(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left && !right) return 0;
  if (!left) return -1;
  if (!right) return 1;
  return compareVersions(left, right);
}

function satisfiesSingle(version: SemVer, raw: string): boolean {
  const range = raw.trim();
  if (range === "" || range === "*" || range === "x" || range === "latest") return true;

  
  const wildcardMatch = /^(?:=|v)?\s*(\d+)(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?\s*$/.exec(range);
  if (wildcardMatch) {
    const isWildcard = (value: string | undefined): boolean =>
      value === undefined || value === "x" || value === "X" || value === "*";
    if (isWildcard(wildcardMatch[2]) || isWildcard(wildcardMatch[3])) {
      if (version.major !== Number.parseInt(wildcardMatch[1], 10)) return false;
      if (isWildcard(wildcardMatch[2])) return true;
      return version.minor === Number.parseInt(wildcardMatch[2], 10);
    }
  }

  const operatorMatch = /^(>=|<=|>|<|=|\^|~)?\s*(.+)$/.exec(range);
  if (!operatorMatch) return false;
  const operator = operatorMatch[1] ?? "=";
  
  const target = parseVersion(operatorMatch[2].replace(/\.[xX*]/g, ".0"));
  if (!target) return false;

  const comparison = compareVersions(version, target);
  switch (operator) {
    case ">":
      return comparison > 0;
    case ">=":
      return comparison >= 0;
    case "<":
      return comparison < 0;
    case "<=":
      return comparison <= 0;
    case "^": {
      
      if (comparison < 0) return false;
      if (target.major > 0) return version.major === target.major;
      if (target.minor > 0) return version.major === 0 && version.minor === target.minor;
      return version.major === 0 && version.minor === 0 && version.patch === target.patch;
    }
    case "~":
      return (
        comparison >= 0 &&
        version.major === target.major &&
        version.minor === target.minor
      );
    default:
      return comparison === 0;
  }
}

 
export function satisfies(version: string, range: string): boolean {
  const parsed = parseVersion(version);
  if (!parsed) return false;
  const alternatives = range.split("||");
  return alternatives.some((alternative) => {
    const parts = alternative.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return true;
    return parts.every((part) => satisfiesSingle(parsed, part));
  });
}
