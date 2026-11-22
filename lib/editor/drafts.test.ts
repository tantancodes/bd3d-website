import { describe, expect, it } from 'vitest';
import type { CoffinData, Region } from '@/lib/data/schema';
import {
  DraftLayerSchema,
  addEntry,
  attachRegion,
  emptyLayer,
  mergeDrafts,
  removeEntry,
  removeRegion,
} from './drafts';

const region = (id: string, textId: string): Region => ({
  id,
  textId,
  direction: [0, 0, -1],
  rotation: 0,
  dash: 0,
  lines: [
    [0, 0, 0, 1, 0, 0],
    [1, 0, 0, 1, 1, 0],
    [1, 1, 0, 0, 0, 0],
  ],
});

const source: CoffinData = {
  slug: 'test',
  source: 'https://example.org/edition',
  model: { name: 'm', quaternion: [0, 0, 0, 1], settings: Array(14).fill(0) },
  areas: [region('a1', 'e1')],
  annotations: [
    {
      id: 'e1',
      title: 'Lid',
      kind: 'inscription',
      description: '',
      fragments: [],
      areaIds: ['a1'],
    },
  ],
};

describe('draft layer', () => {
  it('adds new entries and extra locations, and merges them into the edition', () => {
    let layer = addEntry(emptyLayer('test'), region('draft-area-1', 'draft-entry-1'), {
      id: 'draft-entry-1',
      title: 'New',
      kind: 'interpretation',
      description: 'note',
      fragments: [],
      areaIds: [],
    });
    layer = attachRegion(layer, region('draft-area-2', 'x'), 'e1');
    layer = attachRegion(layer, region('draft-area-3', 'x'), 'draft-entry-1');
    expect(DraftLayerSchema.parse(layer)).toBeTruthy();

    const merged = mergeDrafts(source, layer);
    expect(merged.areas.map((a) => a.id)).toEqual([
      'a1',
      'draft-area-1',
      'draft-area-2',
      'draft-area-3',
    ]);
    expect(merged.annotations.find((a) => a.id === 'e1')?.areaIds).toEqual(['a1', 'draft-area-2']);
    expect(merged.annotations.find((a) => a.id === 'draft-entry-1')?.areaIds).toEqual([
      'draft-area-1',
      'draft-area-3',
    ]);
    expect(merged.areas.find((a) => a.id === 'draft-area-2')?.textId).toBe('e1');
    // The source edition is never mutated.
    expect(source.annotations[0].areaIds).toEqual(['a1']);
  });

  it('removes regions, and entries left without a region', () => {
    let layer = addEntry(emptyLayer('test'), region('draft-area-1', 'draft-entry-1'), {
      id: 'draft-entry-1',
      title: 'New',
      kind: 'inscription',
      description: '',
      fragments: [],
      areaIds: [],
    });
    layer = attachRegion(layer, region('draft-area-2', 'x'), 'e1');
    expect(removeRegion(layer, 'draft-area-2').attached).toEqual({});
    const cleared = removeEntry(layer, 'draft-entry-1');
    expect(cleared.annotations).toEqual([]);
    expect(cleared.areas.map((a) => a.id)).toEqual(['draft-area-2']);
  });
});
