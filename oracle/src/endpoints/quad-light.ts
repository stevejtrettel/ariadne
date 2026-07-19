// Area sampling of a quad emitter: uniform by area over the two triangles,
// density reported in area measure. The conversion to solid angle is not this
// module's business — it is a measure conversion whose Jacobian the
// propagator supplies (src/propagator/); the estimator composes the two.

import type { QuadGeometry } from '../geometry/primitives';
import type { Vec3 } from '../geometry/vec';
import { add, cross, length, normalize, scale, sub } from '../geometry/vec';

export interface AreaSample {
  readonly point: Vec3;
  /** Front-face normal at the sampled point. */
  readonly normal: Vec3;
  /** Density in area measure (per unit area). */
  readonly pdfArea: number;
}

/** Uniform-by-area sample of a quad: pick a triangle proportionally to area,
 * then a uniform point via the √-barycentric map. */
export function sampleQuadArea(geometry: QuadGeometry, u: readonly [number, number]): AreaSample {
  const [v0, v1, v2, v3] = geometry.vertices;
  const e1 = sub(v1, v0);
  const e2 = sub(v2, v0);
  const e3 = sub(v3, v0);
  const area1 = 0.5 * length(cross(e1, e2));
  const area2 = 0.5 * length(cross(e2, e3));
  const total = area1 + area2;
  let u1 = u[0];
  const u2 = u[1];
  let a: Vec3, b: Vec3, c: Vec3;
  if (u1 * total < area1) {
    u1 = (u1 * total) / area1;
    [a, b, c] = [v0, v1, v2];
  } else {
    u1 = (u1 * total - area1) / area2;
    [a, b, c] = [v0, v2, v3];
  }
  const su = Math.sqrt(u1);
  const point = add(add(scale(a, 1 - su), scale(b, su * (1 - u2))), scale(c, su * u2));
  const normal = normalize(cross(sub(b, a), sub(c, a)));
  return { point, normal, pdfArea: 1 / total };
}
