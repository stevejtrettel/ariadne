// The Euclidean propagator: straight lines, unique connections, r²/cosθ
// spread. The degenerate case that makes the general vocabulary look like
// overkill — which is exactly why the vocabulary is enforced here first.

import type { Vec3 } from '../geometry/vec';
import { length, scale, sub } from '../geometry/vec';
import type { Connection, Propagator } from './propagator';

// Origin offset for self-intersection escape (design/08): the Wächter–Binder
// scale-invariant offset — each hit-point component moves ±OFFSET_INT_ULPS
// integer ulps along the normal, with an absolute fallback for components
// near zero (our walls sit on coordinate planes; the experiment-007 dark
// pixel's vertex had x ≈ −1.8e-5). Replaces the flat 1e-3 ORIGIN_EPSILON,
// which experiment 007 caught losing to ~2–3e-3 f32 hit-position error at
// scene scale (both dissected anomalies).
//
// f32-SPECIFIED (design/06 precision policy, like the wavelength map): both
// sides compute the offset in f32 ulp space — spawn origins are
// decision-adjacent geometry, and a side-dependent offset magnitude would
// fork paths at every epsilon-marginal comparand. The CPU consequently
// traces from f32-quantized spawn origins; it remains the f64 oracle
// everywhere else. Constants verbatim from Wächter & Binder, Ray Tracing
// Gems ch. 6 ("no parameter tweaking" is the method's stated virtue);
// measured margin over the reprojected intersector's error floor is ~140×
// at Cornell scale (design/08's planning study).
const OFFSET_INT_ULPS = 256;
const OFFSET_ORIGIN_BOUND = 1 / 32;
const OFFSET_FLOAT_SCALE = 1 / 65536;

const offsetView = new DataView(new ArrayBuffer(4));

function offsetComponent(p: number, n: number): number {
  const pf = Math.fround(p);
  const nf = Math.fround(n);
  if (Math.abs(pf) < OFFSET_ORIGIN_BOUND) {
    return Math.fround(pf + Math.fround(OFFSET_FLOAT_SCALE * nf));
  }
  const ulps = Math.trunc(OFFSET_INT_ULPS * nf);
  offsetView.setFloat32(0, pf);
  offsetView.setInt32(0, offsetView.getInt32(0) + (pf < 0 ? -ulps : ulps));
  return offsetView.getFloat32(0);
}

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
    return {
      x: offsetComponent(position.x, normal.x),
      y: offsetComponent(position.y, normal.y),
      z: offsetComponent(position.z, normal.z),
    };
  },
};
