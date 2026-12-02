// A Euclidean quad, intersected as two triangles (the measured Cornell quads are
// near-planar but not exactly planar — two triangles are exact for the data as
// given). Möller–Trumbore per triangle (re-derived; JGT 1997), with the hit
// point from the barycentrics and the base vertex added *last* so a
// coordinate-plane quad keeps its plane-axis component exact (the near-zero
// offset branch needs it — exp-008). Cross-checked to the first attempt.

import { fromPoints, unionPoint } from '../../accel';
import type { AABB } from '../../accel';
import { decomposedMeasure, density } from '../../measure';
import type { AbsolutelyContinuous, DecomposedMeasure } from '../../measure';
import type { Point, Tangent, Vec3 } from '../../propagator';
import { ANALYTIC_POSITION_ERROR } from '../geometry';
import type { CarrierPoint, Shape, SurfacePoint } from '../geometry';
import { add, cross, dot, length, normalize, scale, sub } from '../vec';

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

/**
 * The quad as a position-sampleable carrier (doc 05 §2): the uniform-by-area
 * probability measure over its points, in area measure — a
 * `DecomposedMeasure<CarrierPoint, 'area'>` with a single AC part of density
 * 1/A. Same two-triangle decomposition as the intersector above (exact for the
 * near-planar measured quads), same winding-defined outward normal, base vertex
 * added last for the same exactness reason. The within-draw is 2 axes
 * (EmissionPosU/V): the triangle choice folds into a rescale of the first.
 *
 * X is *this carrier's* points: `density` answers the foreign-point question
 * for points on the quad (a hit being MIS-weighed against NEE); points off the
 * carrier are outside the measure's space, not density zero.
 */
export function quadPositions(
  v0: Point,
  v1: Point,
  v2: Point,
  v3: Point,
): DecomposedMeasure<CarrierPoint, 'area'> {
  const tri = (a: Point, b: Point, c: Point) => {
    const e1 = sub(b, a);
    const e2 = sub(c, a);
    const n = cross(e1, e2);
    return { v0: a, e1, e2, area: length(n) / 2, normal: normalize(n) };
  };
  const t1 = tri(v0, v1, v2);
  const t2 = tri(v0, v2, v3);
  const A = t1.area + t2.area;
  const s = t1.area / A; // P(first triangle) — selection by area fraction

  const carrierPoint = (
    t: { v0: Point; e1: Vec3; e2: Vec3; normal: Vec3 },
    a: number,
    b: number,
  ): CarrierPoint => {
    const position = add(add(scale(t.e1, a), scale(t.e2, b)), t.v0); // base vertex last
    return {
      position,
      normal: { base: position, dir: t.normal },
      positionError: ANALYTIC_POSITION_ERROR,
    };
  };

  const ac: AbsolutelyContinuous<CarrierPoint, 'area'> = {
    mass: 1,
    sample(within) {
      const u = within[0]!;
      const v = within[1]!;
      // Triangle by area fraction, the selector's residue rescaled to [0,1).
      const first = u < s;
      const t = first ? t1 : t2;
      let a = first ? u / s : (u - s) / (1 - s);
      let b = v;
      // Square → triangle: fold the upper half across the diagonal
      // (area-preserving, so the point stays uniform).
      if (a + b > 1) {
        a = 1 - a;
        b = 1 - b;
      }
      return { point: carrierPoint(t, a, b), density: density<'area'>(1 / A) };
    },
    density: () => density<'area'>(1 / A),
  };

  return decomposedMeasure({ ac });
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
