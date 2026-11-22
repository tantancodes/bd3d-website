import { z } from 'zod';
import {
  AnnotationSchema,
  RegionSchema,
  type Annotation,
  type CoffinData,
  type Region,
} from '@/lib/data/schema';

/**
 * Annotations drawn in the editor. They use the same schema as imported editions so a
 * draft layer can be exported and merged into `data/coffins/<slug>.json` unchanged.
 * Ids are prefixed so they can never collide with source ids.
 */
export const DRAFT_PREFIX = 'draft-';

export const DraftLayerSchema = z.object({
  slug: z.string().min(1),
  areas: z.array(RegionSchema),
  annotations: z.array(AnnotationSchema),
  /** Regions added to entries that come from the source edition: entry id → region ids. */
  attached: z.record(z.string(), z.array(z.string())),
  /** Centimetres per display unit, if the editor calibrated the scale. */
  cmPerUnit: z.number().positive().nullable(),
});

export type DraftLayer = z.infer<typeof DraftLayerSchema>;

export const emptyLayer = (slug: string): DraftLayer => ({
  slug,
  areas: [],
  annotations: [],
  attached: {},
  cmPerUnit: null,
});

export const isDraftId = (id: string) => id.startsWith(DRAFT_PREFIX);

export function draftId(kind: 'area' | 'entry'): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${DRAFT_PREFIX}${kind}-${random}`;
}

/** Source edition plus the draft layer, as one edition the viewer can render. */
export function mergeDrafts(data: CoffinData, layer: DraftLayer): CoffinData {
  if (!layer.areas.length && !layer.annotations.length) return data;
  const annotations = data.annotations.map((entry) => {
    const extra = layer.attached[entry.id];
    return extra?.length ? { ...entry, areaIds: [...entry.areaIds, ...extra] } : entry;
  });
  return {
    ...data,
    areas: [...data.areas, ...layer.areas],
    annotations: [...annotations, ...layer.annotations],
  };
}

/** Adds a region as a new entry. */
export function addEntry(layer: DraftLayer, region: Region, entry: Annotation): DraftLayer {
  return {
    ...layer,
    areas: [...layer.areas, region],
    annotations: [...layer.annotations, { ...entry, areaIds: [region.id] }],
  };
}

/** Adds a region as another location of an existing entry (draft or source). */
export function attachRegion(layer: DraftLayer, region: Region, entryId: string): DraftLayer {
  const areas = [...layer.areas, { ...region, textId: entryId }];
  const draft = layer.annotations.find((a) => a.id === entryId);
  if (draft)
    return {
      ...layer,
      areas,
      annotations: layer.annotations.map((a) =>
        a.id === entryId ? { ...a, areaIds: [...a.areaIds, region.id] } : a,
      ),
    };
  return {
    ...layer,
    areas,
    attached: { ...layer.attached, [entryId]: [...(layer.attached[entryId] ?? []), region.id] },
  };
}

/** Removes a drafted region; a draft entry left without any region is removed with it. */
export function removeRegion(layer: DraftLayer, regionId: string): DraftLayer {
  const annotations = layer.annotations
    .map((a) => ({ ...a, areaIds: a.areaIds.filter((id) => id !== regionId) }))
    .filter((a) => a.areaIds.length > 0);
  const attached = Object.fromEntries(
    Object.entries(layer.attached)
      .map(([entry, ids]) => [entry, ids.filter((id) => id !== regionId)] as const)
      .filter(([, ids]) => ids.length > 0),
  );
  return { ...layer, areas: layer.areas.filter((r) => r.id !== regionId), annotations, attached };
}

/** Removes a draft entry and every region drawn for it. */
export function removeEntry(layer: DraftLayer, entryId: string): DraftLayer {
  const entry = layer.annotations.find((a) => a.id === entryId);
  if (!entry) return layer;
  return entry.areaIds.reduce(removeRegion, layer);
}

const storageKey = (slug: string) => `bd3d.drafts.${slug}`;

export function loadLayer(slug: string): DraftLayer {
  try {
    const raw = window.localStorage.getItem(storageKey(slug));
    if (!raw) return emptyLayer(slug);
    const parsed = DraftLayerSchema.safeParse(JSON.parse(raw));
    return parsed.success && parsed.data.slug === slug ? parsed.data : emptyLayer(slug);
  } catch {
    return emptyLayer(slug);
  }
}

export function saveLayer(layer: DraftLayer) {
  try {
    window.localStorage.setItem(storageKey(layer.slug), JSON.stringify(layer));
  } catch {
    // Storage can be full or disabled; drafts then last for this visit only.
  }
}

/** The export file: the draft layer plus provenance, ready to review and merge. */
export function exportLayer(layer: DraftLayer, source: string) {
  return JSON.stringify(
    {
      format: 'bd3d-draft-layer@1',
      exportedAt: new Date().toISOString(),
      source,
      ...layer,
    },
    null,
    2,
  );
}
