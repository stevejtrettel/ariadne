// Analytic primitives for the milestone-1 slice: spheres and quadrilaterals
// (the measured Cornell quads are near-planar but not exactly planar, so a
// quad is intersected as two triangles — exact for the data as given).
//
// Scope note: intersection here is *traversal* against the Euclidean
// propagator's straight-line segments. The propagator/traversal division of
// labor is decision-space question 5, deliberately open; when a non-line
// propagator arrives (milestone 2), tracing joins the propagator contract
// (src/propagator/) and this module's role narrows to surface geometry.

import type { Vec3 } from './vec';
import { add, cross, dot, length, normalize, scale, sub } from './vec';

export interface Ray {
  readonly origin: Vec3;
  /** Unit length. */
  readonly direction: Vec3;
}

export interface SphereGeometry {
  readonly kind: 'sphere';
  readonly center: Vec3;
  readonly radius: number;
}

export interface QuadGeometry {
  readonly kind: 'quad';
  /** Vertices in source order; winding defines the front face via the
   * right-hand rule (n = (v1−v0) × (v2−v0), normalized). */
  readonly vertices: readonly [Vec3, Vec3, Vec3, Vec3];
}

export type Geometry = SphereGeometry | QuadGeometry;

export interface GeometryHit {
  readonly t: number;
  readonly position: Vec3;
  /** Geometric normal, oriented by the primitive (outward for spheres, front
   * face for quads) — not flipped toward the ray. */
  readonly normal: Vec3;
}

export function intersect(geometry: Geometry, ray: Ray, tMin: number): GeometryHit | null {
  return geometry.kind === 'sphere'
    ? intersectSphere(geometry, ray, tMin)
    : intersectQuad(geometry, ray, tMin);
}

// Quadratic in t for |o + t·d − c|² = r², d unit — in the numerically stable
// form (design/08; pbrt-v4 §6.8.3 / §6.2.2): the discriminant via the
// closest-approach vector v = oc − b·d as (r+|v|)(r−|v|) — the naive b²−c
// cancels catastrophically at scene-scale |oc| (experiment 004: 1.7e-3
// relative; the mechanism behind both experiment-007 anomalies) — roots via
// the q-formula (t₁ = c/q), and the hit point *reprojected* onto the sphere,
// bounding its off-surface error at ~2 ulps of |p−c| regardless of ray
// length. In f64 the rewrite is numerically invisible; the twin keeps the
// formula identical across the bridge.
function intersectSphere(sphere: SphereGeometry, ray: Ray, tMin: number): GeometryHit | null {
  const oc = sub(ray.origin, sphere.center);
  const b = dot(oc, ray.direction);
  const c = dot(oc, oc) - sphere.radius * sphere.radius;
  const v = sub(oc, scale(ray.direction, b));
  const vLength = length(v);
  const discriminant = (sphere.radius + vLength) * (sphere.radius - vLength);
  if (discriminant < 0) return null;
  const q = b < 0 ? -(b - Math.sqrt(discriminant)) : -(b + Math.sqrt(discriminant));
  const t0 = q;
  const t1 = q !== 0 ? c / q : q;
  let t = Math.min(t0, t1);
  if (t < tMin) t = Math.max(t0, t1);
  if (t < tMin) return null;
  const along = add(ray.origin, scale(ray.direction, t));
  const spoke = sub(along, sphere.center);
  const position = add(sphere.center, scale(spoke, sphere.radius / length(spoke)));
  return { t, position, normal: scale(sub(position, sphere.center), 1 / sphere.radius) };
}

function intersectQuad(quad: QuadGeometry, ray: Ray, tMin: number): GeometryHit | null {
  const [v0, v1, v2, v3] = quad.vertices;
  return intersectTriangle(v0, v1, v2, ray, tMin) ?? intersectTriangle(v0, v2, v3, ray, tMin);
}

// Möller & Trumbore 1997, "Fast, Minimum Storage Ray/Triangle Intersection"
// (Journal of Graphics Tools 2(1)) — the standard barycentric formulation.
// Exported for the path transcript's triangle-bit derivation (design/07),
// matching the public WGSL twin `intersect_triangle`.
export function intersectTriangle(
  v0: Vec3,
  v1: Vec3,
  v2: Vec3,
  ray: Ray,
  tMin: number,
): GeometryHit | null {
  const e1 = sub(v1, v0);
  const e2 = sub(v2, v0);
  const p = cross(ray.direction, e2);
  const det = dot(e1, p);
  if (Math.abs(det) < 1e-12) return null; // parallel
  const invDet = 1 / det;
  const s = sub(ray.origin, v0);
  const u = dot(s, p) * invDet;
  if (u < 0 || u > 1) return null;
  const q = cross(s, e1);
  const v = dot(ray.direction, q) * invDet;
  if (v < 0 || u + v > 1) return null;
  const t = dot(e2, q) * invDet;
  if (t < tMin) return null;
  // The hit point from the barycentrics, base vertex added last (design/08;
  // the NVIDIA self-intersection guidance): the error of each component
  // scales with the *vertex* coordinates entering the interpolation, not
  // with the ray length — a coordinate-plane quad (our floor/ceiling/walls)
  // gets its plane-axis component exact, which the near-zero branch of the
  // origin offset requires. `origin + t·d` carries ~t·ε absolute error and
  // produced phantom re-hits the moment t_min stopped masking them
  // (experiment 008's mid-run finding).
  return {
    t,
    position: add(add(scale(e1, u), scale(e2, v)), v0),
    normal: normalize(cross(e1, e2)),
  };
}

/** Area of a quad (sum of its two triangles) — the light sampler's measure. */
export function quadArea(quad: QuadGeometry): number {
  const [v0, v1, v2, v3] = quad.vertices;
  const a1 = 0.5 * Math.hypot(...vecTuple(cross(sub(v1, v0), sub(v2, v0))));
  const a2 = 0.5 * Math.hypot(...vecTuple(cross(sub(v2, v0), sub(v3, v0))));
  return a1 + a2;
}

function vecTuple(v: Vec3): [number, number, number] {
  return [v.x, v.y, v.z];
}
