import { describe, expect, it } from 'vitest';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { regionPolygon } from './regions';
import {
  drapeSegment,
  formatArea,
  formatLength,
  pathLength,
  polygonArea,
  regionFromPath,
  type SurfacePoint,
} from './surface';
import { RegionSchema } from '@/lib/data/schema';

const up = new Vector3(0, 1, 0);
const at = (x: number, y: number, z: number): SurfacePoint => ({
  position: new Vector3(x, y, z),
  normal: up.clone(),
});

describe('drapeSegment', () => {
  it('follows the surface instead of the chord', () => {
    // A unit sphere: the projector returns the point on the sphere along the ray.
    const sphere = (p: Vector3) => p.clone().normalize();
    const a = { position: new Vector3(1, 0, 0), normal: new Vector3(1, 0, 0) };
    const b = { position: new Vector3(0, 1, 0), normal: new Vector3(0, 1, 0) };
    const path = [a.position, ...drapeSegment(a, b, sphere)];
    // Quarter great circle is π/2; the chord is √2.
    expect(pathLength(path)).toBeCloseTo(Math.PI / 2, 3);
    expect(path.at(-1)).toEqual(b.position);
  });

  it('keeps the straight sample where the projector misses', () => {
    const path = drapeSegment(at(0, 0, 0), at(1, 0, 0), () => null);
    expect(pathLength([new Vector3(), ...path])).toBeCloseTo(1, 9);
  });
});

describe('polygonArea', () => {
  it('measures convex and concave polygons in any plane', () => {
    const square = [
      new Vector3(0, 0, 0),
      new Vector3(2, 0, 0),
      new Vector3(2, 0, 2),
      new Vector3(0, 0, 2),
    ];
    expect(polygonArea(square)).toBeCloseTo(4);
    const ell = [
      new Vector3(0, 0, 0),
      new Vector3(2, 0, 0),
      new Vector3(2, 1, 0),
      new Vector3(1, 1, 0),
      new Vector3(1, 2, 0),
      new Vector3(0, 2, 0),
    ];
    expect(polygonArea(ell)).toBeCloseTo(3);
  });
});

describe('regionFromPath', () => {
  it('produces a schema-valid region in model space that round-trips to display space', () => {
    const orientation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
    const matrix = new Matrix4().compose(
      new Vector3(0.5, -1, 0),
      orientation,
      new Vector3(2, 2, 2),
    );
    const path = [new Vector3(0, 0, 0), new Vector3(1, 0, 0), new Vector3(1, 0, 1)];
    const region = regionFromPath('draft-area-1', 'draft-entry-1', path, up, matrix, orientation);
    expect(RegionSchema.parse(region)).toBeTruthy();
    expect(region.lines).toHaveLength(3);
    const back = regionPolygon(region).map((p) => p.applyMatrix4(matrix));
    back.slice(0, 3).forEach((p, i) => expect(p.distanceTo(path[i])).toBeLessThan(1e-5));
    // The stored direction points into the surface, as in the source editions.
    const inward = new Vector3(...region.direction).applyQuaternion(orientation);
    expect(inward.dot(up)).toBeCloseTo(-1);
  });
});

describe('units', () => {
  it('labels uncalibrated display units and converts calibrated ones', () => {
    expect(formatLength(1.5, null)).toBe('1.500 u');
    expect(formatLength(1.5, { cmPerUnit: 20 })).toBe('30.0 cm');
    expect(formatLength(10, { cmPerUnit: 20 })).toBe('2.00 m');
    expect(formatArea(1, { cmPerUnit: 10 })).toBe('100.0 cm²');
  });
});
