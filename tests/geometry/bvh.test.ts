// The gate (design/10 §5): the binned-SAH BVH is a *pure optimization* over
// brute force, so `bvhAggregate === linearAggregate` — identical hit/miss,
// primId, t, and position — over a large randomized stress. Plus AABB soundness
// and the empty/single edge cases. Deterministic PRNG so the stress is
// reproducible (no Math.random).

import { describe, expect, it } from 'vitest';

import { bvhAggregate, linearAggregate, quad, sphere } from '../../src/geometry';
import type { Shape } from '../../src/geometry';
import type { Point, Tangent } from '../../src/propagator';

function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomScene(rand: () => number, n: number): Shape[] {
  const shapes: Shape[] = [];
  const span = (r: number): number => (rand() * 2 - 1) * r;
  const pt = (r: number): Point => ({ x: span(r), y: span(r), z: span(r) });
  for (let i = 0; i < n; i++) {
    if (rand() < 0.5) {
      shapes.push(sphere(pt(20), 0.5 + rand() * 3));
    } else {
      const o = pt(20);
      const e1 = pt(4);
      const e2 = pt(4);
      shapes.push(
        quad(
          o,
          { x: o.x + e1.x, y: o.y + e1.y, z: o.z + e1.z },
          { x: o.x + e1.x + e2.x, y: o.y + e1.y + e2.y, z: o.z + e1.z + e2.z },
          { x: o.x + e2.x, y: o.y + e2.y, z: o.z + e2.z },
        ),
      );
    }
  }
  return shapes;
}

function randomRay(rand: () => number): Tangent {
  const base: Point = {
    x: (rand() * 2 - 1) * 30,
    y: (rand() * 2 - 1) * 30,
    z: (rand() * 2 - 1) * 30,
  };
  const d = { x: rand() * 2 - 1, y: rand() * 2 - 1, z: rand() * 2 - 1 };
  const l = Math.hypot(d.x, d.y, d.z) || 1;
  return { base, dir: { x: d.x / l, y: d.y / l, z: d.z / l } };
}

describe('BVH === linearAggregate (the gate)', () => {
  const rand = mulberry32(0xa11ce);
  const shapes = randomScene(rand, 120);
  const bvh = bvhAggregate(shapes);
  const lin = linearAggregate(shapes);

  it('agrees on every ray: hit/miss, primId, t, position', () => {
    for (let i = 0; i < 4000; i++) {
      const ray = randomRay(rand);
      const a = bvh.intersect(ray, 0, Infinity);
      const b = lin.intersect(ray, 0, Infinity);
      expect(a === null).toBe(b === null);
      if (a !== null && b !== null) {
        expect(a.primId).toBe(b.primId); // random f64 → no exact-distance ties
        expect(a.t).toBeCloseTo(b.t, 12);
        expect(a.position.x).toBeCloseTo(b.position.x, 12);
        expect(a.position.y).toBeCloseTo(b.position.y, 12);
        expect(a.position.z).toBeCloseTo(b.position.z, 12);
      }
    }
  });

  it('agrees on occlusion over the same battery', () => {
    for (let i = 0; i < 2000; i++) {
      const ray = randomRay(rand);
      const tMax = 5 + rand() * 40;
      expect(bvh.occluded(ray, 0, tMax)).toBe(lin.occluded(ray, 0, tMax));
    }
  });
});

describe('BVH edge cases', () => {
  const ray: Tangent = { base: { x: 0, y: 0, z: 5 }, dir: { x: 0, y: 0, z: -1 } };

  it('an empty scene misses everything', () => {
    const empty = bvhAggregate([]);
    expect(empty.intersect(ray, 0, Infinity)).toBeNull();
    expect(empty.occluded(ray, 0, Infinity)).toBe(false);
  });

  it('a single-shape scene matches the shape directly', () => {
    const agg = bvhAggregate([sphere({ x: 0, y: 0, z: 0 }, 1)]);
    const h = agg.intersect(ray, 0, Infinity)!;
    expect(h.primId).toBe(0);
    expect(h.t).toBeCloseTo(4, 12);
  });
});

describe('AABB soundness (a shape lies inside its bounds)', () => {
  const inside = (p: Point, b: { min: Point; max: Point }): boolean =>
    p.x >= b.min.x &&
    p.x <= b.max.x &&
    p.y >= b.min.y &&
    p.y <= b.max.y &&
    p.z >= b.min.z &&
    p.z <= b.max.z;

  it('sphere axis extremes are within its bounds', () => {
    const b = sphere({ x: 1, y: 2, z: 3 }, 2).bounds();
    for (const p of [
      { x: 3, y: 2, z: 3 },
      { x: -1, y: 2, z: 3 },
      { x: 1, y: 4, z: 3 },
      { x: 1, y: 0, z: 3 },
      { x: 1, y: 2, z: 5 },
      { x: 1, y: 2, z: 1 },
    ]) {
      expect(inside(p, b)).toBe(true);
    }
  });

  it('quad vertices are within its bounds', () => {
    const verts: [Point, Point, Point, Point] = [
      { x: -1, y: 0, z: 2 },
      { x: 3, y: 1, z: 2 },
      { x: 3, y: 4, z: 2 },
      { x: -1, y: 4, z: 2 },
    ];
    const b = quad(verts[0], verts[1], verts[2], verts[3]).bounds();
    for (const v of verts) expect(inside(v, b)).toBe(true);
  });
});
