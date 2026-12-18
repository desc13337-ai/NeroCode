import { memo, type ReactNode } from "react";

interface TextNode {
  kind: "text";
  value: string;
  variant?: "normal" | "bold" | "italic" | "roman";
}
interface FractionNode {
  kind: "fraction";
  top: MathNode[];
  bottom: MathNode[];
}
interface RootNode {
  kind: "root";
  value: MathNode[];
  index?: MathNode[];
}
interface ScriptNode {
  kind: "script";
  base: MathNode;
  sup?: MathNode[];
  sub?: MathNode[];
}
interface GroupNode {
  kind: "group";
  value: MathNode[];
}
type MathNode = TextNode | FractionNode | RootNode | ScriptNode | GroupNode;

const SYMBOLS: Record<string, string> = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ε",
  varepsilon: "ϵ",
  zeta: "ζ",
  eta: "η",
  theta: "θ",
  vartheta: "ϑ",
  iota: "ι",
  kappa: "κ",
  lambda: "λ",
  mu: "μ",
  nu: "ν",
  xi: "ξ",
  pi: "π",
  varpi: "ϖ",
  rho: "ρ",
  sigma: "σ",
  tau: "τ",
  upsilon: "υ",
  phi: "φ",
  varphi: "ϕ",
  chi: "χ",
  psi: "ψ",
  omega: "ω",
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Xi: "Ξ",
  Pi: "Π",
  Sigma: "Σ",
  Phi: "Φ",
  Psi: "Ψ",
  Omega: "Ω",
  sum: "∑",
  prod: "∏",
  int: "∫",
  iint: "∬",
  iiint: "∭",
  oint: "∮",
  infty: "∞",
  partial: "∂",
  nabla: "∇",
  pm: "±",
  mp: "∓",
  times: "×",
  div: "÷",
  cdot: "·",
  ast: "∗",
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  ne: "≠",
  neq: "≠",
  approx: "≈",
  sim: "∼",
  simeq: "≃",
  equiv: "≡",
  propto: "∝",
  ll: "≪",
  gg: "≫",
  subset: "⊂",
  supset: "⊃",
  subseteq: "⊆",
  supseteq: "⊇",
  in: "∈",
  notin: "∉",
  ni: "∋",
  cup: "∪",
  cap: "∩",
  setminus: "∖",
  emptyset: "∅",
  forall: "∀",
  exists: "∃",
  nexists: "∄",
  neg: "¬",
  land: "∧",
  lor: "∨",
  to: "→",
  rightarrow: "→",
  leftarrow: "←",
  leftrightarrow: "↔",
  Rightarrow: "⇒",
  Leftarrow: "⇐",
  Leftrightarrow: "⇔",
  mapsto: "↦",
  uparrow: "↑",
  downarrow: "↓",
  ldots: "…",
  cdots: "⋯",
  vdots: "⋮",
  ddots: "⋱",
  angle: "∠",
  degree: "°",
  prime: "′",
  hbar: "ℏ",
  ell: "ℓ",
  Re: "ℜ",
  Im: "ℑ",
};

class FormulaParser {
  private index = 0;
  constructor(private readonly source: string) {}

  parse(stop?: string): MathNode[] {
    const nodes: MathNode[] = [];
    while (this.index < this.source.length) {
      const char = this.source[this.index];
      if (stop && char === stop) {
        this.index += 1;
        break;
      }
      if (/\s/.test(char)) {
        this.index += 1;
        if (nodes.length && (nodes.at(-1) as TextNode).value !== " ")
          nodes.push({ kind: "text", value: " " });
        continue;
      }
      if (char === "{") {
        this.index += 1;
        nodes.push({ kind: "group", value: this.parse("}") });
        continue;
      }
      if ((char === "^" || char === "_") && nodes.length) {
        this.index += 1;
        const value = this.parseArgument();
        const previous = nodes.pop()!;
        const script: ScriptNode =
          previous.kind === "script"
            ? previous
            : { kind: "script", base: previous };
        if (char === "^") script.sup = value;
        else script.sub = value;
        nodes.push(script);
        continue;
      }
      if (char === "\\") {
        nodes.push(this.parseCommand());
        continue;
      }
      const match = this.source.slice(this.index).match(/^[A-Za-z0-9.,]+/);
      if (match) {
        this.index += match[0].length;
        nodes.push({ kind: "text", value: match[0] });
      } else {
        this.index += 1;
        nodes.push({ kind: "text", value: char });
      }
    }
    return nodes;
  }

  private parseArgument(): MathNode[] {
    while (/\s/.test(this.source[this.index] ?? "")) this.index += 1;
    if (this.source[this.index] === "{") {
      this.index += 1;
      return this.parse("}");
    }
    if (this.source[this.index] === "\\") return [this.parseCommand()];
    const value = this.source[this.index] ?? "";
    this.index += value ? 1 : 0;
    return value ? [{ kind: "text", value }] : [];
  }

  private commandName(): string {
    this.index += 1;
    const match = this.source.slice(this.index).match(/^[A-Za-z]+/);
    if (!match) return this.source[this.index++] ?? "";
    this.index += match[0].length;
    return match[0];
  }

  private parseCommand(): MathNode {
    const command = this.commandName();
    if (command === "left" || command === "right") {
      while (/\s/.test(this.source[this.index] ?? "")) this.index += 1;
      const delimiter =
        this.source[this.index] === "\\"
          ? (SYMBOLS[this.commandName()] ?? "")
          : (this.source[this.index++] ?? "");
      return { kind: "text", value: delimiter === "." ? "" : delimiter };
    }
    if (command === "frac" || command === "dfrac" || command === "tfrac") {
      return {
        kind: "fraction",
        top: this.parseArgument(),
        bottom: this.parseArgument(),
      };
    }
    if (command === "sqrt") {
      let index: MathNode[] | undefined;
      while (/\s/.test(this.source[this.index] ?? "")) this.index += 1;
      if (this.source[this.index] === "[") {
        this.index += 1;
        const start = this.index;
        while (
          this.index < this.source.length &&
          this.source[this.index] !== "]"
        )
          this.index += 1;
        index = new FormulaParser(this.source.slice(start, this.index)).parse();
        this.index += 1;
      }
      return { kind: "root", value: this.parseArgument(), index };
    }
    if (
      [
        "text",
        "textrm",
        "mathrm",
        "operatorname",
        "mathbf",
        "boldsymbol",
        "mathit",
      ].includes(command)
    ) {
      const variant =
        command === "mathbf" || command === "boldsymbol"
          ? "bold"
          : command === "mathit"
            ? "italic"
            : "roman";
      const value = this.parseArgument();
      return {
        kind: "group",
        value: value.map((node) =>
          node.kind === "text" ? { ...node, variant } : node,
        ),
      };
    }
    const named = SYMBOLS[command];
    if (named) return { kind: "text", value: named };
    if (
      [
        "sin",
        "cos",
        "tan",
        "cot",
        "sec",
        "csc",
        "log",
        "ln",
        "exp",
        "lim",
        "min",
        "max",
        "det",
        "gcd",
      ].includes(command)
    )
      return { kind: "text", value: command, variant: "roman" };
    if ([",", ";", "!", "quad", "qquad"].includes(command))
      return {
        kind: "text",
        value: command === "qquad" ? " " : command === "quad" ? " " : " ",
      };
    return { kind: "text", value: command ? `\\${command}` : "\\" };
  }
}

function matrix(
  source: string,
): { open: string; close: string; rows: string[][] } | null {
  const match =
    /^\s*\\begin\{(p|b|B|v|V)?matrix\}([\s\S]*?)\\end\{\1?matrix\}\s*$/.exec(
      source,
    );
  if (!match) return null;
  const delimiters: Record<string, [string, string]> = {
    p: ["(", ")"],
    b: ["[", "]"],
    B: ["{", "}"],
    v: ["|", "|"],
    V: ["‖", "‖"],
    "": ["", ""],
  };
  const [open, close] = delimiters[match[1] ?? ""] ?? ["", ""];
  return {
    open,
    close,
    rows: match[2].split(/\\\\/).map((row) => row.split("&")),
  };
}

function renderNodes(nodes: MathNode[], prefix: string): ReactNode[] {
  return nodes.map((node, index) => renderNode(node, `${prefix}-${index}`));
}

function renderNode(node: MathNode, key: string): ReactNode {
  if (node.kind === "text")
    return (
      <span
        key={key}
        className={node.variant ? `math__${node.variant}` : undefined}
      >
        {node.value}
      </span>
    );
  if (node.kind === "group")
    return (
      <span key={key} className="math__group">
        {renderNodes(node.value, key)}
      </span>
    );
  if (node.kind === "fraction")
    return (
      <span key={key} className="math__fraction">
        <span className="math__numerator">
          {renderNodes(node.top, `${key}-n`)}
        </span>
        <span className="math__denominator">
          {renderNodes(node.bottom, `${key}-d`)}
        </span>
      </span>
    );
  if (node.kind === "root")
    return (
      <span key={key} className="math__root">
        {node.index?.length ? (
          <sup className="math__root-index">
            {renderNodes(node.index, `${key}-i`)}
          </sup>
        ) : null}
        <span className="math__radical">√</span>
        <span className="math__radicand">
          {renderNodes(node.value, `${key}-r`)}
        </span>
      </span>
    );
  return (
    <span key={key} className="math__script">
      <span className="math__script-base">
        {renderNode(node.base, `${key}-b`)}
      </span>
      {node.sup?.length ? (
        <sup>{renderNodes(node.sup, `${key}-sup`)}</sup>
      ) : null}
      {node.sub?.length ? (
        <sub>{renderNodes(node.sub, `${key}-sub`)}</sub>
      ) : null}
    </span>
  );
}

function MathFormulaBase({
  source,
  inline = false,
}: {
  source: string;
  inline?: boolean;
}): JSX.Element {
  const cleaned = source.trim().replace(/\\displaystyle\b/g, "");
  const parsedMatrix = matrix(cleaned);
  const body = parsedMatrix ? (
    <span className="math__matrix-wrap">
      <span className="math__delimiter">{parsedMatrix.open}</span>
      <span className="math__matrix">
        {parsedMatrix.rows.map((row, rowIndex) => (
          <span className="math__matrix-row" key={rowIndex}>
            {row.map((cell, cellIndex) => (
              <span className="math__matrix-cell" key={cellIndex}>
                {renderNodes(
                  new FormulaParser(cell).parse(),
                  `m-${rowIndex}-${cellIndex}`,
                )}
              </span>
            ))}
          </span>
        ))}
      </span>
      <span className="math__delimiter">{parsedMatrix.close}</span>
    </span>
  ) : (
    renderNodes(new FormulaParser(cleaned).parse(), "formula")
  );
  return inline ? (
    <span className="math math--inline" title={source}>
      {body}
    </span>
  ) : (
    <div className="math math--block" title={source}>
      {body}
    </div>
  );
}

export const MathFormula = memo(MathFormulaBase);
