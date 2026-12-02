// The point light: the atom-position emitter — the standard citizen that
// exercises the categorical stratum (doc 05 §3: point-light position = atom).
// Position: a single delta at the point (the carrier's, geometry/shapes/
// point.ts). Direction: uniform over the whole sphere — isotropic, so no frame
// exists anywhere in its description (doc 02 §7: frames optional). Value:
// INTENSITY (power per solid angle), not radiance — the position delta
// collapses with radiance's per-area, and only the finite product remains
// (design/11 §4's delta rule in the position slot). Total power = 4π·I, the
// referee identity.
//
// Capabilities (doc 05 §4): sample + evaluate, no intersect — a point cannot
// be hit, so emissive-hit abstains and NEE covers this light exactly (an atom
// connection is categorical: no pdf, MIS weight 1 against any continuous
// competitor).

import { decomposedMeasure } from '../../measure';
import { pointPositions, uniformSphereAt } from '../../geometry';
import { evalSpectral4 } from '../../spectral';
import type { Spectrum } from '../../spectral';
import type { Point } from '../../propagator';
import type { Emitter } from './emitter';

/** An isotropic point light at `p` with spectral radiant intensity
 * `intensity` (W/sr). */
export function pointLight(p: Point, intensity: Spectrum): Emitter {
  const positions = pointPositions(p);
  return {
    position: () => positions,
    direction(at) {
      return decomposedMeasure({ ac: uniformSphereAt(at.position) });
    },
    emitted(_at, _w, λ) {
      return evalSpectral4(intensity, λ); // isotropic: every direction alike
    },
  };
}
