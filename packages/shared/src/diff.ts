// A small line diff. Matron computes the diff herself instead of asking Claude for one.

type Op = { kind: " " | "-" | "+"; line: string };

export interface FileDiff {
  text: string;
  added: number;
  removed: number;
}

/** A unified diff. `before` is null for a new file. */
export function diffFile(path: string, before: string | null, after: string): FileDiff {
  const ops = diffLines(before === null ? [] : splitLines(before), splitLines(after));
  const header = [`--- ${before === null ? "/dev/null" : `a/${path}`}`, `+++ b/${path}`];
  return {
    text: `${[...header, ...hunks(ops)].join("\n")}\n`,
    added: ops.filter((op) => op.kind === "+").length,
    removed: ops.filter((op) => op.kind === "-").length,
  };
}

const NO_NEWLINE = "\n\\ No newline at end of file";

function splitLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split("\n");
  // A missing final newline becomes part of the last line, so adding or removing one shows up.
  const last = lines.pop()!;
  if (last !== "") lines.push(last + NO_NEWLINE);
  return lines;
}

function diffLines(a: string[], b: string[]): Op[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;

  const middle = longestCommon(a.slice(start, a.length - end), b.slice(start, b.length - end));
  const same = (line: string): Op => ({ kind: " ", line });
  return [...a.slice(0, start).map(same), ...middle, ...a.slice(a.length - end).map(same)];
}

function longestCommon(a: string[], b: string[]): Op[] {
  const remove = (line: string): Op => ({ kind: "-", line });
  const add = (line: string): Op => ({ kind: "+", line });
  // The table is quadratic. A rewrite this large is far past the patch limit anyway.
  if (a.length * b.length > 4_000_000) return [...a.map(remove), ...b.map(add)];

  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j]
          ? table[(i + 1) * width + j + 1]! + 1
          : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
    }
  }
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      ops.push({ kind: " ", line: a[i]! });
      i++;
      j++;
    } else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) ops.push(remove(a[i++]!));
    else ops.push(add(b[j++]!));
  }
  return [...ops, ...a.slice(i).map(remove), ...b.slice(j).map(add)];
}

function hunks(ops: Op[], context = 3): string[] {
  const out: string[] = [];
  let index = 0;
  let oldLine = 1;
  let newLine = 1;
  while (index < ops.length) {
    const firstChange = ops.findIndex((op, at) => at >= index && op.kind !== " ");
    if (firstChange === -1) break;
    const start = Math.max(index, firstChange - context);
    oldLine += start - index;
    newLine += start - index;

    let lastChange = firstChange;
    for (let at = firstChange; at < ops.length && at - lastChange <= context * 2; at++) {
      if (ops[at]!.kind !== " ") lastChange = at;
    }
    const end = Math.min(ops.length, lastChange + context + 1);
    const body = ops.slice(start, end);
    const oldCount = body.filter((op) => op.kind !== "+").length;
    const newCount = body.filter((op) => op.kind !== "-").length;
    out.push(`@@ -${oldCount ? oldLine : oldLine - 1},${oldCount} +${newCount ? newLine : newLine - 1},${newCount} @@`);
    for (const op of body) out.push(op.kind + op.line);
    oldLine += oldCount;
    newLine += newCount;
    index = end;
  }
  return out;
}
