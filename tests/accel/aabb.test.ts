// Unit witnesses for the AABB currency and the slab test (design/10 D1/D4).

import { describe, expect, it } from 'vitest';

import {
  EMPTY_AABB,
  centroid,
  fromPoints,
  slabHit,
  surfaceArea,
  union,
  unionPoint,
} from '../../src/accel';

describe('AABB operations', () => {
  it('union of two boxes covers both', () => {
    const a = fromPoints({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 });
    const b = fromPoints({ x: -1, y: 2, z: 0.5 }, { x: 0.5, y: 3, z: 4 });
    const u = union(a, b);
    expect(u.min).toEqual({ x: -1, y: 0, z: 0 });
    expect(u.max).toEqual({ x: 1, y: 3, z: 4 });
  });

  it('unionPoint extends to include a point', () => {
    const u = unionPoint(fromPoints({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 }), {
      x: -2,
      y: 0.5,
      z: 5,
    });
    expect(u.min.x).toBe(-2);
    expect(u.max.z).toBe(5);
  });

  it('surface area of a box, zero for the empty box', () => {
    expect(surfaceArea(fromPoints({ x: 0, y: 0, z: 0 }, { x: 2, y: 3, z: 4 }))).toBe(52); // 2(6+12+8)
    expect(surfaceArea(EMPTY_AABB)).toBe(0);
  });

  it('centroid is the box midpoint', () => {
    expect(centroid(fromPoints({ x: 0, y: 0, z: 0 }, { x: 2, y: 4, z: 6 }))).toEqual({
      x: 1,
      y: 2,
      z: 3,
    });
  });
});

describe('slab test', () => {
  const box = fromPoints({ x: -1, y: -1, z: -1 }, { x: 1, y: 1, z: 1 });

  it('hits a box the ray points at', () => {
    expect(slabHit(box, { x: 0, y: 0, z: 5 }, { x: 0, y: 0, z: -1 }, 0, Infinity)).toBe(true);
  });

  it('misses a box the ray points away from', () => {
    expect(slabHit(box, { x: 0, y: 0, z: 5 }, { x: 0, y: 0, z: 1 }, 0, Infinity)).toBe(false);
  });

  it('misses a box outside the ray tube', () => {
    expect(slabHit(box, { x: 5, y: 5, z: 5 }, { x: 0, y: 0, z: -1 }, 0, Infinity)).toBe(false);
  });

  it('respects tMax (the box lies beyond the ray end)', () => {
    expect(slabHit(box, { x: 0, y: 0, z: 5 }, { x: 0, y: 0, z: -1 }, 0, 3)).toBe(false); // enters at t=4
  });

  it('a ray parallel to a slab, its origin inside, hits', () => {
    expect(slabHit(box, { x: -5, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, 0, Infinity)).toBe(true);
  });

  it('a ray parallel to a slab, its origin outside, misses', () => {
    expect(slabHit(box, { x: -5, y: 5, z: 0 }, { x: 1, y: 0, z: 0 }, 0, Infinity)).toBe(false);
  });
});
