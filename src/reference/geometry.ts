// Analytic primitives for the milestone-1 slice: spheres and quadrilaterals
// (the measured Cornell quads are near-planar but not exactly planar, so a
// quad is intersected as two triangles — exact for the data as given).
// Segment tracing here is the Euclidean propagator's job written naively; the
// general propagator vocabulary (docs/overview/03) arrives with milestone 2,
// and this file is what it will replace.

import type { Vec3 } from './vec';
import { add, cross, dot, normalize, scale, sub } from './vec';

export interface Ray {
  readonly origin: Vec3;
  /** Unit length. */
  readonly direction: Vec3;
}

/** Offset applied along the normal when spawning rays, to escape the surface
 * just intersected. Scene units are mm-scale (box ≈ 550 units); 1e-3 is far
 * above f64 noise and far below any feature size. */
export const ORIGIN_EPSILON = 1e-3;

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

function intersectSphere(sphere: SphereGeometry, ray: Ray, tMin: number): GeometryHit | null {
  // Standard quadratic in t for |o + t·d − c|² = r², d unit.
  const oc = sub(ray.origin, sphere.center);
  const b = dot(oc, ray.direction);
  const c = dot(oc, oc) - sphere.radius * sphere.radius;
  const discriminant = b * b - c;
  if (discriminant < 0) return null;
  const sqrtD = Math.sqrt(discriminant);
  let t = -b - sqrtD;
  if (t < tMin) t = -b + sqrtD;
  if (t < tMin) return null;
  const position = add(ray.origin, scale(ray.direction, t));
  return { t, position, normal: scale(sub(position, sphere.center), 1 / sphere.radius) };
}

function intersectQuad(quad: QuadGeometry, ray: Ray, tMin: number): GeometryHit | null {
  const [v0, v1, v2, v3] = quad.vertices;
  return intersectTriangle(v0, v1, v2, ray, tMin) ?? intersectTriangle(v0, v2, v3, ray, tMin);
}

// Möller & Trumbore 1997, "Fast, Minimum Storage Ray/Triangle Intersection"
// (Journal of Graphics Tools 2(1)) — the standard barycentric formulation.
function intersectTriangle(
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
  return {
    t,
    position: add(ray.origin, scale(ray.direction, t)),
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
