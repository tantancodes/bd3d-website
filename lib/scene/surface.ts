import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Region } from '@/lib/data/schema';

/** A point picked on the mesh, in display space, with the outward surface normal there. */
export type SurfacePoint = { position: Vector3; normal: Vector3 };

/**
 * Finds the mesh surface near `point` by casting along `-normal` from just above it.
 * Returns null when nothing is hit (the caller keeps the straight-line sample).
 */
export type SurfaceProjector = (point: Vector3, normal: Vector3) => Vector3 | null;

/** Display-space spacing between draped samples. Models are normalized to 4 units long. */
export const DRAPE_STEP = 0.015;
const MAX_SAMPLES = 64;

/**
 * Lays the segment a→b onto the surface: samples the straight chord and projects each
 * sample back onto the mesh along the interpolated normal. The result follows the
 * curvature between the two picks instead of cutting through the object, so lengths are
 * measured along the surface. Endpoints are returned unchanged; the start is excluded so
 * consecutive segments can be concatenated without duplicate joints.
 */
export function drapeSegment(a: SurfacePoint, b: SurfacePoint, project: SurfaceProjector) {
  const chord = a.position.distanceTo(b.position);
  const samples = Math.min(MAX_SAMPLES, Math.max(1, Math.ceil(chord / DRAPE_STEP)));
  const out: Vector3[] = [];
  for (let i = 1; i < samples; i++) {
    const t = i / samples;
    const point = a.position.clone().lerp(b.position, t);
    const normal = a.normal.clone().lerp(b.normal, t).normalize();
    out.push(project(point, normal) ?? point);
  }
  out.push(b.position.clone());
  return out;
}

/** Total length of a polyline. */
export function pathLength(points: Vector3[], closed = false): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += points[i - 1].distanceTo(points[i]);
  if (closed && points.length > 2) total += points[points.length - 1].distanceTo(points[0]);
  return total;
}

/**
 * Vector area of a closed polygon (Newell's method): its direction is the best-fit plane
 * normal and its length the area of the polygon projected onto that plane. Exact for
 * planar polygons, convex or not; for a curved patch it is the plan (projected) area.
 */
export function vectorArea(points: Vector3[]): Vector3 {
  const sum = new Vector3();
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    sum.x += (p.y - q.y) * (p.z + q.z);
    sum.y += (p.z - q.z) * (p.x + q.x);
    sum.z += (p.x - q.x) * (p.y + q.y);
  }
  return sum.multiplyScalar(0.5);
}

export function polygonArea(points: Vector3[]): number {
  return points.length < 3 ? 0 : vectorArea(points).length();
}

/** Mean outward surface normal of the picks (the region's facing direction). */
export function outwardNormal(picks: SurfacePoint[]): Vector3 {
  const mean = picks.reduce((sum, p) => sum.add(p.normal), new Vector3());
  if (mean.lengthSq() < 1e-12) return new Vector3(0, 0, 1);
  return mean.normalize();
}

/**
 * Converts a closed draped path in display space into a region in the edition's model
 * space, the same shape as imported regions: consecutive edges plus the inward viewing
 * direction (the source records directions pointing into the surface).
 */
export function regionFromPath(
  id: string,
  textId: string,
  path: Vector3[],
  outward: Vector3,
  matrix: Matrix4,
  orientation: Quaternion,
): Region {
  const toModel = matrix.clone().invert();
  const model = path.map((p) => p.clone().applyMatrix4(toModel));
  const lines = model.map((p, i) => {
    const q = model[(i + 1) % model.length];
    return [p.x, p.y, p.z, q.x, q.y, q.z].map(round);
  });
  const inward = outward.clone().applyQuaternion(orientation.clone().invert()).negate().normalize();
  return {
    id,
    textId,
    direction: [round(inward.x), round(inward.y), round(inward.z)],
    rotation: 0,
    dash: 0,
    lines,
  };
}

/** Drops consecutive points closer than `epsilon` (draping can produce near-duplicates). */
export function dedupe(points: Vector3[], epsilon = 1e-5): Vector3[] {
  return points.filter((p, i) => i === 0 || p.distanceTo(points[i - 1]) > epsilon);
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Scale calibration: how many centimetres one display unit represents on this object. */
export type Calibration = { cmPerUnit: number } | null;

export function formatLength(units: number, calibration: Calibration): string {
  if (!calibration) return `${units.toFixed(3)} u`;
  const cm = units * calibration.cmPerUnit;
  return cm >= 100 ? `${(cm / 100).toFixed(2)} m` : `${cm.toFixed(1)} cm`;
}

export function formatArea(units2: number, calibration: Calibration): string {
  if (!calibration) return `${units2.toFixed(4)} u²`;
  const cm2 = units2 * calibration.cmPerUnit ** 2;
  return cm2 >= 10000 ? `${(cm2 / 10000).toFixed(3)} m²` : `${cm2.toFixed(1)} cm²`;
}
