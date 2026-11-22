import { GLYPH_BOXES, UNITS_PER_EM } from './glyph-metrics';

/**
 * Layout of Unicode hieroglyphic text into quadrats (composed groups), for text that the
 * bundled NewGardinerComposed font cannot shape: that font only carries ligatures for
 * the groups in the Amenirdis edition. Signs are drawn from NewGardiner, which holds the
 * whole Unicode block at U+E000 + offset, and positioned from their ink boxes.
 *
 * Supported controls: vertical joiner U+13430, horizontal joiner U+13431, and segment
 * begin/end U+13437/U+13438. Horizontal joining binds more tightly than vertical.
 */

const BLOCK = 0x13000;
const BLOCK_END = 0x1342f;
const V = 0x13430;
const H = 0x13431;
const BEGIN = 0x13437;
const END = 0x13438;
const SUPPORTED = new Set([V, H, BEGIN, END]);

type Node = { kind: 'sign'; offset: number } | { kind: 'v' | 'h'; items: Node[] };

/** True when every code point is a sign or a control this layout supports. */
export function canCompose(text: string): boolean {
  return [...text].every((c) => {
    const cp = c.codePointAt(0)!;
    return (cp >= BLOCK && cp <= BLOCK_END) || SUPPORTED.has(cp) || /\s/.test(c);
  });
}

export function parseGroups(text: string): Node[] {
  const cps = [...text].map((c) => c.codePointAt(0)!);
  let pos = 0;
  const isSign = (cp: number | undefined) => cp !== undefined && cp >= BLOCK && cp <= BLOCK_END;

  function atom(): Node | null {
    const cp = cps[pos];
    if (cp === BEGIN) {
      pos++;
      const inner = vertical();
      if (cps[pos] === END) pos++;
      return inner;
    }
    if (!isSign(cp)) return null;
    pos++;
    return { kind: 'sign', offset: cp - BLOCK };
  }
  function sequence(kind: 'v' | 'h', joiner: number, next: () => Node | null): Node | null {
    const items: Node[] = [];
    const first = next();
    if (first) items.push(first);
    while (cps[pos] === joiner) {
      pos++;
      const item = next();
      if (item) items.push(item);
    }
    return items.length > 1 ? { kind, items } : (items[0] ?? null);
  }
  const horizontal = () => sequence('h', H, atom);
  const vertical = (): Node | null => sequence('v', V, horizontal);

  const groups: Node[] = [];
  while (pos < cps.length) {
    const start = pos;
    const group = vertical();
    if (group) groups.push(group);
    if (pos === start) pos++;
  }
  return groups;
}

/** One sign placed in em units: top-left of its ink box and its scale. */
export type PlacedSign = { char: string; x: number; y: number; scale: number; box: number[] };
type Box = { w: number; h: number; signs: PlacedSign[] };

const GAP = 0.08;

function measure(node: Node): Box {
  if (node.kind === 'sign') {
    const box = GLYPH_BOXES[node.offset] ?? [0, 0, 0, 0];
    const w = (box[2] - box[0]) / UNITS_PER_EM;
    const h = (box[3] - box[1]) / UNITS_PER_EM;
    const char = String.fromCodePoint(0xe000 + node.offset);
    return { w, h, signs: [{ char, x: 0, y: 0, scale: 1, box }] };
  }
  const children = node.items.map(measure);
  const horizontal = node.kind === 'h';
  const w = horizontal
    ? children.reduce((s, c) => s + c.w, 0) + GAP * (children.length - 1)
    : Math.max(...children.map((c) => c.w));
  const h = horizontal
    ? Math.max(...children.map((c) => c.h))
    : children.reduce((s, c) => s + c.h, 0) + GAP * (children.length - 1);
  const signs: PlacedSign[] = [];
  let cursor = 0;
  for (const child of children) {
    const dx = horizontal ? cursor : (w - child.w) / 2;
    const dy = horizontal ? (h - child.h) / 2 : cursor;
    for (const s of child.signs) signs.push({ ...s, x: s.x + dx, y: s.y + dy });
    cursor += (horizontal ? child.w : child.h) + GAP;
  }
  return { w, h, signs };
}

function scaled(box: Box, s: number): Box {
  return {
    w: box.w * s,
    h: box.h * s,
    signs: box.signs.map((p) => ({ ...p, x: p.x * s, y: p.y * s, scale: p.scale * s })),
  };
}

/** Maximum width of a quadrat relative to its height. */
const MAX_WIDTH = 1.6;

/**
 * Lays out a line of groups. Each group is scaled down (never up) to fit one em high and
 * at most MAX_WIDTH em wide, then centred vertically on the line.
 */
export function layoutLine(text: string): { width: number; signs: PlacedSign[] } {
  const signs: PlacedSign[] = [];
  let x = 0;
  for (const group of parseGroups(text)) {
    const natural = measure(group);
    const s = Math.min(1, 1 / Math.max(natural.h, 1e-6), MAX_WIDTH / Math.max(natural.w, 1e-6));
    const box = scaled(natural, s);
    const top = (1 - box.h) / 2;
    for (const p of box.signs) signs.push({ ...p, x: p.x + x, y: p.y + top });
    x += box.w + GAP * 1.5;
  }
  return { width: Math.max(0, x - GAP * 1.5), signs };
}
