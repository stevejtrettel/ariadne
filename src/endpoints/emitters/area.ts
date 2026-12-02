// The area light: the diffuse (Lambertian) emitter on a position-sampleable
// surface carrier — the census occupant (doc 05 §3: position smooth, direction
// smooth). One-sided: it emits from the carrier's front face and is dark
// behind, matching the first attempt's one-sided quad light as physics, not
// convention (design/09 §emission).
//
// Direction is cosine-weighted (pdf cosθ/π) — the importance-sampled choice
// for Lambertian emission (radiance constant ⇒ emitted power density ∝ cosθ) —
// stated in the frame the spot's normal gives, carried out to based Tangents
// through that frame (geometry/directions.ts); the frame never leaves this
// file. The closed-form consequence the referee pins: a full emission draw has
// exact per-sample power estimate L_e·cosθ/((1/A)(cosθ/π)) = π·A·L_e.

import { decomposedMeasure } from '../../measure';
import type { DecomposedMeasure } from '../../measure';
import { cosineHemisphere, directionsThroughFrame, frameFromNormal } from '../../geometry';
import type { CarrierPoint, Frame } from '../../geometry';
import { evalSpectral4, spectral4 } from '../../spectral';
import type { Spectrum } from '../../spectral';
import type { Emitter } from './emitter';

/** The area light's chart: the frame of the spot's normal. A surface carrier
 * always has one; composing this emitter with a normal-less carrier is a
 * construction error, said loudly. */
function surfaceFrame(at: CarrierPoint): Frame {
  if (at.normal === null) {
    throw new Error('areaLight needs a surface carrier: this spot has no normal');
  }
  return frameFromNormal(at.position, at.normal.dir);
}

/** A one-sided Lambertian area light over `positions` (a surface carrier's
 * measure, e.g. `quadPositions`), emitting constant spectral radiance
 * `radiance`. */
export function areaLight(
  positions: DecomposedMeasure<CarrierPoint, 'area'>,
  radiance: Spectrum,
): Emitter {
  return {
    position: () => positions,
    direction(at) {
      return decomposedMeasure({
        ac: directionsThroughFrame(cosineHemisphere, surfaceFrame(at)),
      });
    },
    emitted(at, w, λ) {
      // Front side ⇔ w has positive component along the normal — read in the
      // spot's chart, the one sanctioned crossing (geometry's Frame).
      return surfaceFrame(at).toLocal(w).z > 0 ? evalSpectral4(radiance, λ) : spectral4(0);
    },
  };
}
