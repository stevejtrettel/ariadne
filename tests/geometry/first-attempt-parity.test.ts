// Secondary cross-check: our clean intersectors vs the first attempt's, over a
// battery of rays. Same re-derived formulas (stable sphere quadratic +
// reprojection; Möller–Trumbore with base vertex last), so agreement is tight in
// f64 — a disagreement beyond tolerance is a finding, not an automatic loss to
// the old code. First-attempt imports are sanctioned in tests only.

import { describe, expect, it } from 'vitest';

import { quad, sphere } from '../../src/geometry';
import type { Point, Tangent } from '../../src/propagator';
import { intersect as firstAttemptIntersect } from '../../first-attempt/src/geometry';

const REL = 1e-9;
function relClose(a: number, b: number): boolean {
  return Math.abs(a - b) <= REL * Math.max(Math.abs(a), Math.abs(b), 1);
}
function vecClose(a: Point, b: Point): boolean {
  return relClose(a.x, b.x) && relClose(a.y, b.y) && relClose(a.z, b.z);
}
function unit(v: Point): Point {
  const l = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}
const ray = (base: Point, dir: Point): Tangent => ({ base, dir });

const ORIGINS: Point[] = [
  { x: 0, y: 0, z: 5 },
  { x: 3, y: 3, z: 3 },
  { x: 0.1, y: -0.2, z: 10 },
  { x: 100, y: 100, z: 100 },
];
const DIRS: Point[] = [
  { x: 0, y: 0, z: -1 },
  { x: 0, y: -1, z: 0 },
  unit({ x: -1, y: -1, z: -1 }),
  unit({ x: 1, y: -2, z: 0.5 }),
];

describe('first-attempt cross-check: sphere', () => {
  it('agrees on hit/miss, t, position, and normal over the battery', () => {
    const center: Point = { x: 0.3, y: -0.2, z: 0.1 };
    const radius = 1.5;
    const ours = sphere(center, radius);
    for (const o of ORIGINS) {
      for (const d of DIRS) {
        const a = ours.intersect(ray(o, d), 0, Infinity);
        const b = firstAttemptIntersect(
          { kind: 'sphere', center, radius },
          { origin: o, direction: d },
          0,
        );
        expect(a === null).toBe(b === null);
        if (a && b) {
          expect(relClose(a.t, b.t)).toBe(true);
          expect(vecClose(a.position, b.position)).toBe(true);
          expect(vecClose(a.normal.dir, b.normal)).toBe(true);
        }
      }
    }
  });
});

describe('first-attempt cross-check: quad', () => {
  it('agrees on hit/miss, t, position, and normal over the battery', () => {
    const verts: [Point, Point, Point, Point] = [
      { x: -1, y: -1, z: 0 },
      { x: 1, y: -1, z: 0 },
      { x: 1, y: 1, z: 0 },
      { x: -1, y: 1, z: 0 },
    ];
    const ours = quad(verts[0], verts[1], verts[2], verts[3]);
    for (const o of ORIGINS) {
      for (const d of DIRS) {
        const a = ours.intersect(ray(o, d), 0, Infinity);
        const b = firstAttemptIntersect(
          { kind: 'quad', vertices: verts },
          { origin: o, direction: d },
          0,
        );
        expect(a === null).toBe(b === null);
        if (a && b) {
          expect(relClose(a.t, b.t)).toBe(true);
          expect(vecClose(a.position, b.position)).toBe(true);
          expect(vecClose(a.normal.dir, b.normal)).toBe(true);
        }
      }
    }
  });
});
