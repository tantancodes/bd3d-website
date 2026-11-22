'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Matrix4, Quaternion, Vector3 } from 'three';
import type { Annotation, Region } from '@/lib/data/schema';
import {
  addEntry,
  attachRegion,
  draftId,
  emptyLayer,
  exportLayer,
  loadLayer,
  removeEntry,
  removeRegion,
  saveLayer,
  type DraftLayer,
} from '@/lib/editor/drafts';
import {
  dedupe,
  outwardNormal,
  pathLength,
  polygonArea,
  regionFromPath,
  type SurfacePoint,
} from '@/lib/scene/surface';

export type EditorTool = 'region' | 'measure';

/** What the 3D scene exposes to the editor once the model is on screen. */
export type SurfaceApi = {
  /** Draped samples from a to b (b included, a excluded), in display space. */
  drape: (a: SurfacePoint, b: SurfacePoint) => Vector3[];
  matrix: Matrix4;
  orientation: Quaternion;
};

/** Entry fields written in the composer; ids and locations are filled in on save. */
export type EntryDraft = Pick<Annotation, 'kind' | 'title' | 'description' | 'fragments'>;

/**
 * Editor mode: pick points on the surface by raycasting, drape the edges between them
 * onto the mesh, and either close them into a region (then annotate it) or read off a
 * measurement along the surface. Drafts persist per object in local storage.
 */
export function useSurfaceEditor(slug: string, source: string) {
  const [active, setActive] = useState(false);
  const [tool, setToolState] = useState<EditorTool>('region');
  const [picks, setPicks] = useState<SurfacePoint[]>([]);
  const [segments, setSegments] = useState<Vector3[][]>([]);
  const [closing, setClosing] = useState<Vector3[] | null>(null);
  const [hover, setHover] = useState<Vector3 | null>(null);
  const [layer, setLayer] = useState<DraftLayer>(() => emptyLayer(slug));
  const [loaded, setLoaded] = useState(false);
  const [savedRegion, setSavedRegion] = useState<string | null>(null);
  const api = useRef<SurfaceApi | null>(null);

  // Local storage is only readable in the browser, after hydration.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from storage
    setLayer(loadLayer(slug));
    setLoaded(true);
  }, [slug]);
  useEffect(() => {
    if (loaded) saveLayer(layer);
  }, [layer, loaded]);

  const finished = closing !== null;
  const path = useMemo(() => {
    if (!picks.length) return [];
    const points = [picks[0].position, ...segments.flat(), ...(closing ?? [])];
    return dedupe(points);
  }, [picks, segments, closing]);

  const measurement = useMemo(() => {
    const isRegion = tool === 'region' && finished;
    // A closed region's path ends back at its first point; measure the loop without it.
    const loop = isRegion ? path.slice(0, -1) : path;
    return {
      length: pathLength(path),
      chord: picks.length > 1 ? picks[0].position.distanceTo(picks[picks.length - 1].position) : 0,
      area: isRegion ? polygonArea(loop) : 0,
      points: picks.length,
    };
  }, [path, picks, tool, finished]);

  const reset = useCallback(() => {
    setPicks([]);
    setSegments([]);
    setClosing(null);
  }, []);

  const close = useCallback(() => {
    const surface = api.current;
    if (!surface || finished) return;
    const minimum = tool === 'region' ? 3 : 2;
    if (picks.length < minimum) return;
    setClosing(
      tool === 'region' ? surface.drape(picks[picks.length - 1], picks[0]) : ([] as Vector3[]),
    );
  }, [finished, picks, tool]);

  const addPick = useCallback(
    (pick: SurfacePoint, nearFirst: boolean) => {
      const surface = api.current;
      if (!surface) return;
      // A finished measurement is replaced by the next one; a finished region waits in the composer.
      if (finished) {
        if (tool === 'region') return;
        setPicks([pick]);
        setSegments([]);
        setClosing(null);
        return;
      }
      if (tool === 'region' && nearFirst && picks.length >= 3) return close();
      const previous = picks[picks.length - 1];
      setPicks([...picks, pick]);
      if (previous) setSegments([...segments, surface.drape(previous, pick)]);
    },
    [close, finished, picks, segments, tool],
  );

  const undo = useCallback(() => {
    if (finished) return setClosing(null);
    setPicks((p) => p.slice(0, -1));
    setSegments((s) => s.slice(0, -1));
  }, [finished]);

  const setTool = useCallback(
    (next: EditorTool) => {
      setToolState(next);
      reset();
    },
    [reset],
  );

  const toggle = useCallback(() => {
    setActive((on) => !on);
    reset();
    setHover(null);
  }, [reset]);

  /** Escape: drop the current shape, or leave editor mode when there is none. */
  const escape = useCallback(() => {
    if (picks.length) return reset();
    setActive(false);
  }, [picks.length, reset]);

  /** The closed shape as a region in model space, ready to store. */
  const buildRegion = useCallback(
    (textId: string): Region | null => {
      const surface = api.current;
      if (!surface || tool !== 'region' || !finished) return null;
      return regionFromPath(
        draftId('area'),
        textId,
        path.slice(0, -1),
        outwardNormal(picks),
        surface.matrix,
        surface.orientation,
      );
    },
    [finished, path, picks, tool],
  );

  const saveAsEntry = useCallback(
    (fields: EntryDraft) => {
      const entryId = draftId('entry');
      const region = buildRegion(entryId);
      if (!region) return;
      setLayer((l) => addEntry(l, region, { id: entryId, areaIds: [region.id], ...fields }));
      setSavedRegion(region.id);
      reset();
    },
    [buildRegion, reset],
  );

  const saveToEntry = useCallback(
    (entryId: string) => {
      const region = buildRegion(entryId);
      if (!region) return;
      setLayer((l) => attachRegion(l, region, entryId));
      setSavedRegion(region.id);
      reset();
    },
    [buildRegion, reset],
  );

  const calibrate = useCallback(
    (centimetres: number | null) => {
      setLayer((l) => ({
        ...l,
        cmPerUnit: centimetres && measurement.length > 0 ? centimetres / measurement.length : null,
      }));
    },
    [measurement.length],
  );

  const download = useCallback(() => {
    const blob = new Blob([exportLayer(layer, source)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slug}.draft-annotations.json`;
    link.click();
    URL.revokeObjectURL(url);
  }, [layer, slug, source]);

  // Enter closes the shape and Backspace removes the last point, unless typing.
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable]')) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        close();
      } else if (
        event.key === 'Backspace' ||
        (event.key === 'z' && (event.metaKey || event.ctrlKey))
      ) {
        event.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, close, undo]);

  return {
    active,
    tool,
    picks,
    path,
    hover,
    finished,
    composing: active && tool === 'region' && finished,
    measurement,
    layer,
    calibration: layer.cmPerUnit ? { cmPerUnit: layer.cmPerUnit } : null,
    savedRegion,
    api,
    toggle,
    setTool,
    addPick,
    setHover,
    undo,
    close,
    escape,
    discard: reset,
    saveAsEntry,
    saveToEntry,
    calibrate,
    download,
    clearSaved: () => setSavedRegion(null),
    removeRegion: (id: string) => setLayer((l) => removeRegion(l, id)),
    removeEntry: (id: string) => setLayer((l) => removeEntry(l, id)),
  };
}

export type SurfaceEditor = ReturnType<typeof useSurfaceEditor>;
