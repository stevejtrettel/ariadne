// The Euclidean propagator: straight lines, unique connections, r²/cosθ
// spread. The degenerate case that makes the general vocabulary look like
// overkill — which is exactly why the vocabulary is enforced here first.

import type { Vec3 } from '../geometry/vec';
import { add, length, scale, sub } from '../geometry/vec';
import type { Connection, Propagator } from './propagator';

/** Offset applied along the normal when spawning segments, to escape the
 * surface just intersected. Scene units are mm-scale (box ≈ 550 units); 1e-3
 * is far above f64 noise and far below any feature size. Known f32 risk on
 * the GPU side, pre-registered in the phase plan: may need scaling by
 * distance when the engine meets real scenes. */
export const ORIGIN_EPSILON = 1e-3;

export const euclidean: Propagator = {
  connect(a: Vec3, b: Vec3): readonly Connection[] {
    const span = sub(b, a);
    const distance = length(span);
    if (distance === 0) return [];
    const direction = scale(span, 1 / distance);
    return [
      {
        direction,
        arrivalDirection: direction,
        distance,
        areaToSolidAngle(cosTheta: number): number {
          return (distance * distance) / cosTheta;
        },
      },
    ];
  },

  offsetOrigin(position: Vec3, normal: Vec3): Vec3 {
    return add(position, scale(normal, ORIGIN_EPSILON));
  },
};
