// Hand-derived witnesses for geometry: what "correct" means, pinned by direct
// computation, independent of the first attempt (doc 04 §7). The contract of
// doc 02 §5 — intersection, the surface point's stated facts, the frame as the
// one ambient↔local crossing, and the linear aggregate as the definition.

import { describe, expect, it } from 'vitest';

import { frameFromNormal, linearAggregate, quad, sphere } from '../../src/geometry';
import type { Point, Tangent } from '../../src/propagator';

const ray = (base: Point, dir: Point): Tangent => ({ base, dir });

describe('sphere intersection', () => {
  const unit = sphere({ x: 0, y: 0, z: 0 }, 1);
  const down = ray({ x: 0, y: 0, z: 5 }, { x: 0, y: 0, z: -1 }); // roots at t=4, t=6

  it('hits the sphere and reports a point on the surface', () => {
    const h = unit.intersect(down, 0, Infinity)!;
    expect(h.t).toBeCloseTo(4, 12);
    expect(h.position.z).toBeCloseTo(1, 12);
    expect(Math.hypot(h.position.x, h.position.y, h.position.z)).toBeCloseTo(1, 12);
  });

  it('the normal is unit, outward, and based at the hit', () => {
    const h = unit.intersect(down, 0, Infinity)!;
    const n = h.normal.dir;
    expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 12);
    expect(n.z).toBeCloseTo(1, 12); // outward at (0,0,1)
    expect(h.normal.base).toBe(h.position);
  });

  it('front face from outside, back face from inside', () => {
    expect(unit.intersect(down, 0, Infinity)!.frontFace).toBe(true);
    const out = unit.intersect(ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), 0, Infinity)!;
    expect(out.frontFace).toBe(false);
  });

  it('misses when the ray does not point at the sphere', () => {
    expect(unit.intersect(ray({ x: 0, y: 0, z: 5 }, { x: 0, y: 1, z: 0 }), 0, Infinity)).toBeNull();
  });

  it('respects tMin and tMax (culls the near root, takes the far)', () => {
    expect(unit.intersect(down, 0, 3)).toBeNull(); // nearest hit t=4 is past tMax
    const back = unit.intersect(down, 4.5, Infinity)!;
    expect(back.t).toBeCloseTo(6, 12);
    expect(back.position.z).toBeCloseTo(-1, 12);
  });

  it('reprojection keeps the hit exactly on the sphere from a distant origin', () => {
    const big = sphere({ x: 0, y: 0, z: 0 }, 2);
    const h = big.intersect(ray({ x: 0, y: 0, z: 1e6 }, { x: 0, y: 0, z: -1 }), 0, Infinity)!;
    expect(Math.hypot(h.position.x, h.position.y, h.position.z)).toBeCloseTo(2, 9);
  });
});

describe('quad intersection', () => {
  // CCW winding in the z=0 plane → outward normal +z
  const q = quad(
    { x: -1, y: -1, z: 0 },
    { x: 1, y: -1, z: 0 },
    { x: 1, y: 1, z: 0 },
    { x: -1, y: 1, z: 0 },
  );

  it('hits where the ray crosses the plane, with the plane axis exact', () => {
    const h = q.intersect(ray({ x: 0.2, y: -0.3, z: 5 }, { x: 0, y: 0, z: -1 }), 0, Infinity)!;
    expect(h.t).toBeCloseTo(5, 12);
    expect(h.position.x).toBeCloseTo(0.2, 12);
    expect(h.position.y).toBeCloseTo(-0.3, 12);
    expect(h.position.z).toBe(0); // base-vertex-last keeps the plane axis exact
  });

  it('has the winding-defined outward normal and front face', () => {
    const h = q.intersect(ray({ x: 0, y: 0, z: 5 }, { x: 0, y: 0, z: -1 }), 0, Infinity)!;
    const n = h.normal.dir;
    expect(n.z).toBeCloseTo(1, 12);
    expect(h.frontFace).toBe(true);
  });

  it('misses outside the quad', () => {
    expect(q.intersect(ray({ x: 5, y: 5, z: 5 }, { x: 0, y: 0, z: -1 }), 0, Infinity)).toBeNull();
  });
});

describe('surface frame: the ambient↔local crossing', () => {
  const origin: Point = { x: 1, y: 2, z: 3 };
  const normal = { x: 0.6, y: 0, z: 0.8 }; // unit
  const f = frameFromNormal(origin, normal);

  it('maps the normal to the local z-axis', () => {
    const local = f.toLocal({ base: origin, dir: normal });
    expect(local.x).toBeCloseTo(0, 12);
    expect(local.y).toBeCloseTo(0, 12);
    expect(local.z).toBeCloseTo(1, 12);
  });

  it('round-trips local → ambient → local', () => {
    const local = { x: 0.3, y: -0.4, z: Math.sqrt(1 - 0.09 - 0.16) };
    const back = f.toLocal(f.toAmbient(local));
    expect(back.x).toBeCloseTo(local.x, 12);
    expect(back.y).toBeCloseTo(local.y, 12);
    expect(back.z).toBeCloseTo(local.z, 12);
  });

  it('toAmbient is based at the hit and orthonormal', () => {
    const tx = f.toAmbient({ x: 1, y: 0, z: 0 });
    expect(tx.base).toBe(origin);
    expect(Math.hypot(tx.dir.x, tx.dir.y, tx.dir.z)).toBeCloseTo(1, 12);
    expect(tx.dir.x * normal.x + tx.dir.y * normal.y + tx.dir.z * normal.z).toBeCloseTo(0, 12);
  });
});

describe('linear aggregate', () => {
  const near = sphere({ x: 0, y: 0, z: 0 }, 1); // primId 0
  const far = sphere({ x: 0, y: 0, z: -10 }, 1); // primId 1
  const agg = linearAggregate([near, far]);
  const down = ray({ x: 0, y: 0, z: 5 }, { x: 0, y: 0, z: -1 });

  it('returns the closest hit, with its primId', () => {
    const h = agg.intersect(down, 0, Infinity)!;
    expect(h.primId).toBe(0);
    expect(h.t).toBeCloseTo(4, 12);
  });

  it('occluded when a shape lies between, clear otherwise', () => {
    expect(agg.occluded(down, 0, 25)).toBe(true);
    expect(agg.occluded(ray({ x: 0, y: 3, z: 5 }, { x: 0, y: 0, z: -1 }), 0, 25)).toBe(false);
  });
});
