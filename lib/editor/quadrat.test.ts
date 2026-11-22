import { describe, expect, it } from 'vitest';
import { mdcToUnicode } from './mdc';
import { canCompose, layoutLine, parseGroups } from './quadrat';

describe('quadrat layout', () => {
  it('parses joiners and segments with horizontal binding tighter', () => {
    const groups = parseGroups(mdcToUnicode('R4:t*p-(n:t)*r').unicode);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ kind: 'v', items: [{ kind: 'sign' }, { kind: 'h' }] });
    expect(groups[1]).toMatchObject({ kind: 'h', items: [{ kind: 'v' }, { kind: 'sign' }] });
  });

  it('fits every group within one em and never enlarges a sign', () => {
    const { signs, width } = layoutLine(mdcToUnicode('R4:t*p-n-A1-n:n:n').unicode);
    expect(width).toBeGreaterThan(0);
    for (const s of signs) {
      expect(s.scale).toBeLessThanOrEqual(1);
      const h = ((s.box[3] - s.box[1]) / 1000) * s.scale;
      expect(s.y).toBeGreaterThanOrEqual(-1e-9);
      expect(s.y + h).toBeLessThanOrEqual(1 + 1e-9);
    }
    // A lone flat sign (n, N35) keeps its natural size.
    const flat = layoutLine(mdcToUnicode('n').unicode).signs[0];
    expect(flat.scale).toBe(1);
  });

  it('only composes text it understands', () => {
    expect(canCompose(mdcToUnicode('R4:t*p').unicode)).toBe(true);
    expect(canCompose('\u{13000}\u{13432}\u{13001}')).toBe(false);
  });
});
