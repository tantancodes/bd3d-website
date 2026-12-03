# How accurate are along-surface lengths?

The editor measures a path by draping each segment onto the mesh (`drapeSegment` in `lib/scene/surface.ts`, projector in `CoffinScene.tsx`). This checks those lengths against the true shortest distance along the surface (the geodesic).

## Setup

- **Analytic surfaces.** Sphere and cylinder, radius 0.5 display units, where the geodesic has a formula. 600 point pairs each.
- **Coffin scans.** All six source meshes, normalized to 4 units like the viewer. 90 click pairs per model, 30 in each chord band (0.05–0.2, 0.2–0.5, 0.5–1.0 units). Each pair is two first-hit picks from the same random view, with face normals flipped toward the viewer, the same way `surfaceHit` does it.
- **Reference on meshes.** Shortest path on a Steiner graph (8 extra points per edge, built over faces near the chord), then refined by sliding each path point along its edge until the path stops getting shorter. On a faceted sphere with a known answer, this reference is within 0.034% on average (95th percentile 0.16%) and only ever overestimates.
- Errors are relative: (measured − reference) / reference. Seed 42.

## Results

| | Draped length | Straight chord |
|---|---:|---:|
| Sphere, mean error | 0.004% | 4.5% |
| Cylinder, mean error | 0.06% (max 0.52%) | 2.1% |
| Coffins, median error | **0.08%** | 0.60% |
| Coffins, within 1% | **82.9%** | 55.7% |
| Coffins, within 2% | **88.2%** | 66.5% |
| Coffins, 95th percentile | 10.8% | 20.4% |

Coffin numbers use 526 of 540 pairs (14 excluded, see below). Ray miss rate: 1.1% of projections.

**Step size.** On the 496 pairs without jumps (below), median error is 0.053% at step 0.005, 0.067% at 0.015 (current) and 0.129% at 0.05. Going finer than 0.015 barely helps.

## Where it fails

1. **Jumps (30 of 526 pairs, 5.7%).** A projection ray hits a different part of the object (an overhang, the lid edge, the far wall of a recess) that's closer to the chord than the right surface. The path then zig-zags and overestimates, up to +132%. Detectable: a sample lands more than 5× the nominal step from its neighbor. Most common on Anonymous 1 (12/90).
2. **Cracks in the scan (14 of 540 pairs, 2.6%; Irethoreru and Psamtik-Seneb only).** The two picks look like one surface, but the chord crosses an open boundary (these two meshes have 2,622 and 4,916 open edges). Draping measures straight across; a connected-surface geodesic doesn't exist or has to go around, so these pairs have no valid reference and are excluded.

## Reproduce

```sh
npm i -D three-mesh-bvh
node --experimental-strip-types scripts/validate-drape.mts analytic
node --experimental-strip-types scripts/validate-drape.mts psamtik 90 8 doctor-scaled.obj
```

Results: `docs/metrics/drape-accuracy.json` (per-pair rows included) and `docs/metrics/drape-accuracy-analytic.json`.
