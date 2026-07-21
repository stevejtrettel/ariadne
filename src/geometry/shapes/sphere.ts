// A Euclidean sphere. Intersection in the numerically stable form (re-derived;
// pbrt-v4 §6.8.3): the discriminant via the closest-approach vector
// v = oc − b·d as (r+|v|)(r−|v|) — the naive b²−c cancels catastrophically at
// scene scale — roots via the q-formula (no cancellation), and the hit point
// *reprojected* onto the sphere so its off-surface error is ~2 ulps of |p−c|
// regardless of ray length. Cross-checked to the first attempt within tolerance.

import type { AABB } from '../../accel';
import type { Point, Tangent } from '../../propagator';
import { ANALYTIC_POSITION_ERROR } from '../geometry';
import type { Shape, SurfacePoint } from '../geometry';
import { add, dot, length, scale, sub } from '../vec';

export function sphere(center: Point, radius: number): Shape {
  return {
    bounds(): AABB {
      return {
        min: { x: center.x - radius, y: center.y - radius, z: center.z - radius },
        max: { x: center.x + radius, y: center.y + radius, z: center.z + radius },
      };
    },
    intersect(ray: Tangent, tMin: number, tMax: number): SurfacePoint | null {
      const o = ray.base;
      const d = ray.dir;
      const oc = sub(o, center);
      const b = dot(oc, d);
      const cc = dot(oc, oc) - radius * radius;
      const v = sub(oc, scale(d, b)); // closest-approach offset from the center
      const vLen = length(v);
      const disc = (radius + vLen) * (radius - vLen);
      if (disc < 0) return null;
      const root = Math.sqrt(disc);
      const q = b < 0 ? root - b : -(b + root); // stable q-formula, no cancellation
      const t0 = q;
      const t1 = q !== 0 ? cc / q : q;
      const near = Math.min(t0, t1);
      const far = Math.max(t0, t1);
      const t = near >= tMin && near <= tMax ? near : far >= tMin && far <= tMax ? far : null;
      if (t === null) return null;
      // reproject the along-ray point onto the sphere (bounds off-surface error)
      const spoke = sub(add(o, scale(d, t)), center);
      const position = add(center, scale(spoke, radius / length(spoke)));
      const normal = scale(sub(position, center), 1 / radius); // unit outward
      return {
        t,
        position,
        normal: { base: position, dir: normal },
        positionError: ANALYTIC_POSITION_ERROR,
        frontFace: dot(d, normal) < 0,
      };
    },
  };
}
