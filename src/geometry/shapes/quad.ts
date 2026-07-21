// A Euclidean quad, intersected as two triangles (the measured Cornell quads are
// near-planar but not exactly planar — two triangles are exact for the data as
// given). Möller–Trumbore per triangle (re-derived; JGT 1997), with the hit
// point from the barycentrics and the base vertex added *last* so a
// coordinate-plane quad keeps its plane-axis component exact (the near-zero
// offset branch needs it — exp-008). Cross-checked to the first attempt.

import { fromPoints, unionPoint } from '../../accel';
import type { AABB } from '../../accel';
import type { Point, Tangent } from '../../propagator';
import { ANALYTIC_POSITION_ERROR } from '../geometry';
import type { Shape, SurfacePoint } from '../geometry';
import { add, cross, dot, normalize, scale, sub } from '../vec';

/** Vertices in winding order; the front face is n = (v1−v0) × (v2−v0). */
export function quad(v0: Point, v1: Point, v2: Point, v3: Point): Shape {
  return {
    bounds(): AABB {
      return unionPoint(unionPoint(fromPoints(v0, v1), v2), v3);
    },
    intersect(ray: Tangent, tMin: number, tMax: number): SurfacePoint | null {
      return triangle(v0, v1, v2, ray, tMin, tMax) ?? triangle(v0, v2, v3, ray, tMin, tMax);
    },
  };
}

function triangle(
  v0: Point,
  v1: Point,
  v2: Point,
  ray: Tangent,
  tMin: number,
  tMax: number,
): SurfacePoint | null {
  const e1 = sub(v1, v0);
  const e2 = sub(v2, v0);
  const p = cross(ray.dir, e2);
  const det = dot(e1, p);
  if (Math.abs(det) < 1e-12) return null; // ray parallel to the triangle plane
  const invDet = 1 / det;
  const s = sub(ray.base, v0);
  const u = dot(s, p) * invDet;
  if (u < 0 || u > 1) return null;
  const qv = cross(s, e1);
  const w = dot(ray.dir, qv) * invDet;
  if (w < 0 || u + w > 1) return null;
  const t = dot(e2, qv) * invDet;
  if (t < tMin || t > tMax) return null;
  const position = add(add(scale(e1, u), scale(e2, w)), v0); // base vertex added last
  const nOut = normalize(cross(e1, e2)); // winding-defined front (right-hand rule)
  return {
    t,
    position,
    normal: { base: position, dir: nOut },
    positionError: ANALYTIC_POSITION_ERROR,
    frontFace: dot(ray.dir, nOut) < 0,
  };
}
