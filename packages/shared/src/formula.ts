// A visitor's own sum. It's read into a tree here, and only what's written back from the tree ever goes near a patient.
// There are numbers, one name, five operators and a few of Math's functions. Nothing else can be said in it.

export const FORMULA_LIMITS = { chars: 80, depth: 12 } as const;
const FUNCTIONS = { floor: Math.floor, ceil: Math.ceil, round: Math.round, trunc: Math.trunc, abs: Math.abs, min: Math.min, max: Math.max } as const;
type FunctionName = keyof typeof FUNCTIONS;

type Node =
  | { kind: "number"; value: string }
  | { kind: "name" }
  | { kind: "minus"; of: Node }
  | { kind: "sum"; operator: "+" | "-" | "*" | "/" | "%"; left: Node; right: Node }
  | { kind: "call"; name: FunctionName; of: Node[] };

export interface Formula {
  /** Written again from scratch, so it's safe to put in a file. */
  code: string;
  at(value: number): number;
}
export type FormulaResult = { ok: true; formula: Formula } | { ok: false; why: string };

class Unreadable extends Error {}

/** Reads a sum about `name`, such as `Math.floor(pence * 0.2)`. The `Math.` can be left out. */
export function readFormula(text: string, name: string): FormulaResult {
  try {
    if (text.length > FORMULA_LIMITS.chars) throw new Unreadable(`Keep it under ${FORMULA_LIMITS.chars} characters`);
    const tree = parse(text, name);
    return { ok: true, formula: { code: write(tree, name), at: (value) => work(tree, value) } };
  } catch (error) {
    if (error instanceof Unreadable) return { ok: false, why: error.message };
    throw error;
  }
}

function parse(text: string, name: string): Node {
  const tokens = text.match(/\d+(?:\.\d+)?|\.\d+|[A-Za-z_][\w.]*|\S/g) ?? [];
  let at = 0;
  let depth = 0;
  const take = (...wanted: string[]): string | null => (wanted.includes(tokens[at]!) ? tokens[at++]! : null);
  const need = (wanted: string) => {
    if (!take(wanted)) throw new Unreadable(at < tokens.length ? `I wanted "${wanted}" before "${tokens[at]}"` : `There's a "${wanted}" missing`);
  };
  /** Brackets and minus signs can be nested for ever, and the stack can't. */
  const inside = <T>(read: () => T): T => {
    if (++depth > FORMULA_LIMITS.depth) throw new Unreadable("That's too many brackets");
    const result = read();
    depth--;
    return result;
  };
  const chain = (next: () => Node, ...operators: ("+" | "-" | "*" | "/" | "%")[]): Node => {
    let left = next();
    for (let operator = take(...operators); operator; operator = take(...operators)) {
      left = { kind: "sum", operator: operator as "+", left, right: next() };
    }
    return left;
  };
  const sum = (): Node => chain(product, "+", "-");
  const product = (): Node => chain(single, "*", "/", "%");
  const single = (): Node => {
    if (take("-")) return { kind: "minus", of: inside(single) };
    if (take("(")) {
      const within = inside(sum);
      need(")");
      return within;
    }
    const token = tokens[at++];
    if (token === undefined) throw new Unreadable("There's something missing at the end");
    if (/^[\d.]/.test(token) && token !== ".") {
      const [whole = "", part = ""] = token.split(".");
      if (whole.length > 9 || part.length > 9) throw new Unreadable("That number's too long");
      return { kind: "number", value: `${whole.replace(/^0+(?=\d)/, "") || "0"}${part && `.${part}`}` };
    }
    if (token === name) return { kind: "name" };
    const called = token.replace(/^Math\./, "");
    if (!Object.hasOwn(FUNCTIONS, called)) throw new Unreadable(`I don't know what "${token.slice(0, 20)}" is`);
    need("(");
    const of = [inside(sum)];
    while (take(",")) of.push(inside(sum));
    need(")");
    if (of.length > 1 && called !== "min" && called !== "max") throw new Unreadable(`${called} only takes one number`);
    return { kind: "call", name: called as FunctionName, of };
  };

  const tree = sum();
  if (at < tokens.length) throw new Unreadable(`I can't make sense of "${tokens[at]!.slice(0, 20)}" there`);
  return tree;
}

function write(node: Node, name: string): string {
  const part = (of: Node): string => (of.kind === "sum" || of.kind === "minus" ? `(${write(of, name)})` : write(of, name));
  switch (node.kind) {
    case "number":
      return node.value;
    case "name":
      return name;
    case "minus":
      return `-${part(node.of)}`;
    case "sum":
      return `${part(node.left)} ${node.operator} ${part(node.right)}`;
    case "call":
      return `Math.${node.name}(${node.of.map((each) => write(each, name)).join(", ")})`;
  }
}

function work(node: Node, value: number): number {
  switch (node.kind) {
    case "number":
      return Number(node.value);
    case "name":
      return value;
    case "minus":
      return -work(node.of, value);
    case "call":
      return FUNCTIONS[node.name](...(node.of.map((each) => work(each, value)) as [number]));
    case "sum": {
      const [left, right] = [work(node.left, value), work(node.right, value)];
      if (node.operator === "+") return left + right;
      if (node.operator === "-") return left - right;
      if (node.operator === "*") return left * right;
      return node.operator === "/" ? left / right : left % right;
    }
  }
}
