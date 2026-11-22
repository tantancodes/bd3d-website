import { describe, expect, it } from 'vitest';
import { mdcToUnicode, signFor } from './mdc';

const cp = (s: string) => [...s].map((c) => c.codePointAt(0)!.toString(16).toUpperCase());

describe('signFor', () => {
  it('maps Gardiner codes, two-letter families, variants and phonetic values', () => {
    expect(cp(signFor('A1')!)).toEqual(['13000']);
    expect(cp(signFor('Aa15')!)).toEqual(['1341D']);
    expect(signFor('N35')).toBe(signFor('n'));
    expect(signFor('Htp')).toBe(signFor('R4'));
    expect(signFor('A5a')).toBe(String.fromCodePoint(0x13005));
    expect(signFor('J1')).toBeNull();
    expect(signFor('Z999')).toBeNull();
  });
});

describe('mdcToUnicode', () => {
  it('joins stacks and side-by-side groups with the Unicode format controls', () => {
    const { unicode, unknown } = mdcToUnicode('R4:X1*Q3');
    expect(unknown).toEqual([]);
    // As the Amenirdis edition encodes it: R4, vertical joiner, X1 horizontal joiner Q3.
    expect(cp(unicode)).toEqual(['132B5', '13430', '133CF', '13431', '132AA']);
  });

  it('concatenates groups and reports unknown codes', () => {
    const { unicode, unknown } = mdcToUnicode('R4-t-p-Q99z');
    expect([...unicode]).toHaveLength(3);
    expect(unknown).toEqual(['Q99z']);
  });

  it('honours parentheses', () => {
    const { unicode } = mdcToUnicode('(n:t)*r');
    expect(cp(unicode)).toEqual(['13437', '13216', '13430', '133CF', '13438', '13431', '1308B']);
  });
});
