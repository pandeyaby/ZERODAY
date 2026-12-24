/**
 * A syntax tree copied out of WebAssembly. The engine keeps every file of a
 * project at hand and looks at most nodes several times; asking tree-sitter each
 * time took most of the run and several GB on repositories with thousands of
 * files. Six numbers per node, read once, and the original can be freed.
 */

import type { Tree } from "web-tree-sitter";

const ERROR = 0xffff;

interface Store {
  source: string;
  /** Offset of each line's first character. */
  lines: Int32Array;
  types: Array<string | null>;
  fields: Array<string | null>;
  isNamed: boolean[];
  /** WIDTH numbers per node, in document order: a node's children follow it. */
  data: Int32Array;
}

const WIDTH = 6;
const TYPE = 0;
const START = 1;
const END = 2;
const PARENT = 3;
/** Next sibling, or 0. */
const NEXT = 4;
const FIELD = 5;

function rowOf(lines: Int32Array, index: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lines[mid]! <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The part of tree-sitter's Node the engine uses. */
export class Node {
  readonly type: string;

  constructor(
    private readonly s: Store,
    /** Position in the store: the same node always has the same id. */
    readonly id: number,
  ) {
    const type = s.data[id * WIDTH + TYPE]!;
    this.type = type === ERROR ? "ERROR" : (s.types[type] ?? "");
  }

  get startIndex(): number {
    return this.s.data[this.id * WIDTH + START]!;
  }

  get text(): string {
    const at = this.id * WIDTH;
    return this.s.source.slice(this.s.data[at + START]!, this.s.data[at + END]!);
  }

  get startPosition(): { row: number } {
    return { row: rowOf(this.s.lines, this.s.data[this.id * WIDTH + START]!) };
  }

  get endPosition(): { row: number } {
    return { row: rowOf(this.s.lines, this.s.data[this.id * WIDTH + END]!) };
  }

  get parent(): Node | null {
    const p = this.s.data[this.id * WIDTH + PARENT]!;
    return p < 0 ? null : new Node(this.s, p);
  }

  private firstChild(): number {
    const next = this.id + 1;
    return this.s.data[next * WIDTH + PARENT] === this.id ? next : 0;
  }

  get namedChildren(): Node[] {
    const { data, isNamed } = this.s;
    const out: Node[] = [];
    for (let c = this.firstChild(); c; c = data[c * WIDTH + NEXT]!) {
      const type = data[c * WIDTH + TYPE]!;
      if (type === ERROR || isNamed[type]) out.push(new Node(this.s, c));
    }
    return out;
  }

  child(index: number): Node | null {
    let c = this.firstChild();
    for (; c && index > 0; index--) c = this.s.data[c * WIDTH + NEXT]!;
    return c ? new Node(this.s, c) : null;
  }

  childForFieldName(name: string): Node | null {
    const { data, fields } = this.s;
    for (let c = this.firstChild(); c; c = data[c * WIDTH + NEXT]!) {
      if (fields[data[c * WIDTH + FIELD]!] === name) return new Node(this.s, c);
    }
    return null;
  }

  childrenForFieldName(name: string): Node[] {
    const { data, fields } = this.s;
    const out: Node[] = [];
    for (let c = this.firstChild(); c; c = data[c * WIDTH + NEXT]!) {
      if (fields[data[c * WIDTH + FIELD]!] === name) out.push(new Node(this.s, c));
    }
    return out;
  }
}

const names = new WeakMap<object, Pick<Store, "types" | "fields" | "isNamed">>();

/** Copies `tree` (parsed from `source`). The caller can delete it afterwards. */
export function copyTree(tree: Tree, source: string): Node {
  const lang = tree.language;
  let meta = names.get(lang);
  if (!meta) {
    const count = lang.nodeTypeCount;
    meta = {
      types: Array.from({ length: count }, (_, i) => lang.nodeTypeForId(i)),
      isNamed: Array.from({ length: count }, (_, i) => lang.nodeTypeIsNamed(i)),
      fields: Array.from({ length: lang.fieldCount + 1 }, (_, i) => lang.fieldNameForId(i)),
    };
    names.set(lang, meta);
  }
  const starts = [0];
  for (let i = source.indexOf("\n"); i >= 0; i = source.indexOf("\n", i + 1)) starts.push(i + 1);

  const count = tree.rootNode.descendantCount;
  // One spare row, so that looking for the last node's child finds none.
  const data = new Int32Array((count + 1) * WIDTH);
  data[count * WIDTH + PARENT] = -1;
  const cursor = tree.walk();
  try {
    let id = 0;
    let parent = -1;
    let previous = 0;
    for (;;) {
      const at = id * WIDTH;
      data[at + TYPE] = cursor.nodeTypeId;
      data[at + START] = cursor.startIndex;
      data[at + END] = cursor.endIndex;
      data[at + PARENT] = parent;
      data[at + FIELD] = cursor.currentFieldId;
      if (previous) data[previous * WIDTH + NEXT] = id;
      const here = id++;
      if (cursor.gotoFirstChild()) {
        parent = here;
        previous = 0;
        continue;
      }
      previous = here;
      while (!cursor.gotoNextSibling()) {
        if (!cursor.gotoParent()) return new Node({ source, lines: Int32Array.from(starts), data, ...meta }, 0);
        previous = parent;
        parent = data[parent * WIDTH + PARENT]!;
      }
    }
  } finally {
    cursor.delete();
  }
}
