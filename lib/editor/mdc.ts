import { GARDINER_SIGNS } from './gardiner-signs';

/**
 * Manuel de Codage → Unicode hieroglyphs, so editors can type an inscription the way
 * Egyptologists encode it and store the Unicode text the Amenirdis edition already uses
 * (rendered with NewGardinerComposed).
 *
 *   -   next group             R4-t-p
 *   :   stack vertically       R4:X1
 *   *   place side by side     X1*Q3
 *   ()  group a sub-expression  R4:(X1*Q3)
 *
 * Signs are Gardiner codes (A1, Aa15, N35a) or MdC phonetic values (n, t, Htp, anx).
 * `*` binds more tightly than `:`, as in MdC and Unicode.
 */

const BASE = 0x13000;
const VERTICAL = '\u{13430}';
const HORIZONTAL = '\u{13431}';
const BEGIN = '\u{13437}';
const END = '\u{13438}';

const INDEX = new Map(GARDINER_SIGNS.map((name, i) => [name, i]));

/** Uniliteral and common multiliteral values from the Manuel de Codage. */
const PHONETIC: Record<string, string> = {
  A: 'G1',
  i: 'M17',
  y: 'Z4',
  a: 'D36',
  w: 'G43',
  W: 'Z7',
  b: 'D58',
  p: 'Q3',
  f: 'I9',
  m: 'G17',
  n: 'N35',
  r: 'D21',
  h: 'O4',
  H: 'V28',
  x: 'Aa1',
  X: 'F32',
  z: 'O34',
  s: 'S29',
  S: 'N37',
  q: 'N29',
  k: 'V31',
  g: 'W11',
  t: 'X1',
  T: 'V13',
  d: 'D46',
  D: 'I10',
  anx: 'S34',
  Htp: 'R4',
  nTr: 'R8',
  ra: 'N5',
  pt: 'N1',
  nb: 'V30',
  mr: 'U6',
  nfr: 'F35',
  wsir: 'Q2',
  sA: 'G39',
  Dd: 'R11',
  mn: 'Y5',
  ms: 'F31',
  xpr: 'L1',
  ib: 'F34',
  HqA: 'S38',
  nsw: 'M23',
  sw: 'M23',
  di: 'X8',
  rdi: 'X8',
  Hm: 'U36',
  ir: 'D4',
  nst: 'Q1',
  Dt: 'I10',
  pr: 'O1',
  xt: 'M3',
  aA: 'O29',
  wr: 'G36',
  ka: 'D28',
  bA: 'G29',
  Ax: 'G25',
  imAx: 'F39',
  Hr: 'D2',
  tp: 'D1',
  Ab: 'U23',
};

/** "Aa15" → "AA015", "n35a" → "N035A". */
function unicodeName(code: string): string | null {
  const match = /^(Aa|AA|[A-IK-Za-ik-z])(\d{1,3})([A-Za-z]?)$/.exec(code);
  if (!match) return null;
  const [, family, number, variant] = match;
  return `${family.toUpperCase()}${number.padStart(3, '0')}${variant.toUpperCase()}`;
}

/** The hieroglyph for one sign code or phonetic value, or null when unknown. */
export function signFor(code: string): string | null {
  const gardiner = PHONETIC[code] ?? code;
  const name = unicodeName(gardiner);
  const index = name === null ? undefined : INDEX.get(name);
  return index === undefined ? null : String.fromCodePoint(BASE + index);
}

type Node = { kind: 'sign'; text: string } | { kind: 'v' | 'h'; items: Node[] };

export type MdcResult = { unicode: string; unknown: string[] };

/** Converts an MdC string; unknown sign codes are reported and left out. */
export function mdcToUnicode(input: string): MdcResult {
  const tokens = input.match(/[A-Za-z]+\d*[A-Za-z]?|[:*()-]|\s+/g) ?? [];
  let pos = 0;
  const unknown: string[] = [];
  const peek = () => tokens[pos];

  function atom(): Node | null {
    const token = tokens[pos];
    if (token === undefined) return null;
    if (token === '(') {
      pos++;
      const inner = vertical();
      if (peek() === ')') pos++;
      return inner;
    }
    if (/^[:*()-]$|^\s+$/.test(token)) return null;
    pos++;
    const sign = signFor(token);
    if (!sign) {
      unknown.push(token);
      return null;
    }
    return { kind: 'sign', text: sign };
  }

  function sequence(kind: 'v' | 'h', operator: string, next: () => Node | null): Node | null {
    const items: Node[] = [];
    const first = next();
    if (first) items.push(first);
    while (peek() === operator) {
      pos++;
      const item = next();
      if (item) items.push(item);
    }
    if (items.length <= 1) return items[0] ?? null;
    return { kind, items };
  }

  const horizontal = () => sequence('h', '*', atom);
  const vertical = () => sequence('v', ':', horizontal);

  const groups: Node[] = [];
  while (pos < tokens.length) {
    const start = pos;
    const group = vertical();
    if (group) groups.push(group);
    if (pos === start) pos++; // skip separators and stray operators
  }
  return { unicode: groups.map((g) => emit(g)).join(''), unknown };
}

/**
 * Horizontal joining binds more tightly than vertical in Unicode, as in MdC, so only a
 * stack placed inside a side-by-side group needs a segment (the Amenirdis edition's form).
 */
function emit(node: Node, insideHorizontal = false): string {
  if (node.kind === 'sign') return node.text;
  const horizontal = node.kind === 'h';
  const body = node.items
    .map((item) => emit(item, horizontal))
    .join(horizontal ? HORIZONTAL : VERTICAL);
  return !horizontal && insideHorizontal ? `${BEGIN}${body}${END}` : body;
}
