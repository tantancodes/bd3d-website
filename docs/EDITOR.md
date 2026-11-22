# Editor mode

Press `E` (or **Edit** in the toolbar) on any exhibit. The editor has two tools.

## Region

1. Click points on the object. Each click is a raycast against the mesh; the hit and its face normal are kept.
2. Each edge between two clicks is **draped**: the straight chord is sampled every 0.015 display units and every sample is cast back onto the mesh along the interpolated normal (`lib/scene/surface.ts`). Outlines follow the surface instead of cutting through it.
3. Close the shape by clicking the first point or pressing `Enter`. `⌫` removes the last point; `Esc` clears.
4. The composer replaces the reading panel. Either write a **new entry** (inscription, story or vocabulary, with interlinear fragments) or **add the region as another location** of an existing entry.

The region is stored in the edition's model space, in the same shape as imported regions: consecutive edges, and a viewing direction pointing into the surface. Picking, outlines, camera framing, deep links and the reading panel all work on it unchanged.

### Hieroglyphs

Type Manuel de Codage: Gardiner codes (`A1`, `Aa15`, `N35a`) or phonetic values (`n`, `t`, `Htp`, `di`), with `-` between groups, `:` to stack, `*` side by side and `( )` to group. The text is stored as Unicode with the standard format controls, the encoding the Amenirdis edition uses. Unicode can also be pasted directly.

The bundled `NewGardinerComposed.otf` only contains ligatures for the ten groups in the Amenirdis edition, so it cannot shape new text. Editor text is laid out by `lib/editor/quadrat.ts` instead: signs come from `NewGardiner.ttf` (the whole Unicode block at `U+E000 + offset`) and are placed from their ink boxes (`lib/editor/glyph-metrics.ts`, extracted with fontTools). Groups are scaled down to fit one em, never up.

## Measure

Click along the surface; `Enter` finishes. The readout shows the length along the surface next to the straight-line distance between the ends. Region readouts show the perimeter and the area projected onto the region's best-fit plane (Newell's method).

Display units (`u`) are not physical: every model is normalized to 4 units on its longest side. To set a scale, measure something of known size and enter its real length. The scale is saved per object with the drafts.

## Drafts

Drafts are kept per object in the browser's local storage and merged into the edition for display (`lib/editor/drafts.ts`). Ids start with `draft-`, so they can never collide with source ids, and entries are marked **Draft** in the reading panel, where they can be deleted. **Export** downloads `<slug>.draft-annotations.json`: the regions and entries in the edition schema, plus the entries of the source edition that gained locations, ready for review and merging into `data/coffins/<slug>.json`.

Nothing is written to the source data. Persisting drafts for a team (accounts, review, Supabase with row-level security) is the next step.
