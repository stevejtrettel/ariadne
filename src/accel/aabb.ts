// Axis-aligned bounding boxes in the ambient coordinate chart — the currency
// between a boundable primitive (geometry) and a spatial index (this module).
// Produced by geometry's shapes (`Shape.bounds()`); consumed by the BVH. The
// same producer/consumer split as `ErrorBound` (design/10 D1).

import type { Point, Vec3 } from '../propagator';

export interface AABB {
  readonly min: Point;
  readonly max: Point;
}

/** The empty box (inverted extents) — the identity for `union`. */
export const EMPTY_AABB: AABB = {
  min: { x: Infinity, y: Infinity, z: Infinity },
  max: { x: -Infinity, y: -Infinity, z: -Infinity },
};

/** The box of two points. */
export function fromPoints(a: Point, b: Point): AABB {
  return {
    min: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), z: Math.min(a.z, b.z) },
    max: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), z: Math.max(a.z, b.z) },
  };
}

export function union(a: AABB, b: AABB): AABB {
  return {
    min: {
      x: Math.min(a.min.x, b.min.x),
      y: Math.min(a.min.y, b.min.y),
      z: Math.min(a.min.z, b.min.z),
    },
    max: {
      x: Math.max(a.max.x, b.max.x),
      y: Math.max(a.max.y, b.max.y),
      z: Math.max(a.max.z, b.max.z),
    },
  };
}

export function unionPoint(a: AABB, p: Point): AABB {
  return {
    min: { x: Math.min(a.min.x, p.x), y: Math.min(a.min.y, p.y), z: Math.min(a.min.z, p.z) },
    max: { x: Math.max(a.max.x, p.x), y: Math.max(a.max.y, p.y), z: Math.max(a.max.z, p.z) },
  };
}

export function centroid(a: AABB): Point {
  return {
    x: 0.5 * (a.min.x + a.max.x),
    y: 0.5 * (a.min.y + a.max.y),
    z: 0.5 * (a.min.z + a.max.z),
  };
}

/** Surface area (0 for an empty/degenerate box) — the SAH cost measure. */
export function surfaceArea(a: AABB): number {
  const dx = a.max.x - a.min.x;
  const dy = a.max.y - a.min.y;
  const dz = a.max.z - a.min.z;
  if (dx < 0 || dy < 0 || dz < 0) return 0; // empty
  return 2 * (dx * dy + dy * dz + dz * dx);
}

/**
 * Does the ray meet the box within [tMin, tMax]? The slab test. Conservative on
 * degenerate input (returns true), so it never causes a false *miss* — a false
 * "hit" only costs a wasted primitive test, whereas a false "miss" would drop a
 * real intersection.
 */
export function slabHit(box: AABB, origin: Point, dir: Vec3, tMin: number, tMax: number): boolean {
  let lo = tMin;
  let hi = tMax;
  for (const ax of ['x', 'y', 'z'] as const) {
    const inv = 1 / dir[ax];
    let t0 = (box.min[ax] - origin[ax]) * inv;
    let t1 = (box.max[ax] - origin[ax]) * inv;
    if (t0 > t1) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    lo = t0 > lo ? t0 : lo;
    hi = t1 < hi ? t1 : hi;
    if (hi < lo) return false;
  }
  return true;
}
