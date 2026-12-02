// The emit role (doc 02 §7, doc 05 §2): a rule for producing rays, factored as
// the walkthrough fixed it (2026-07-21) — pick a spot on the carrier, pick a
// leaving direction at that spot, say how much. Each step is a
// DecomposedMeasure; the value rides beside the measure, the materials
// layering (design/11 §4).
//
// Directions are based Tangents — rays in the space, the walk's currency.
// Whatever chart an occupant uses to state its densities stays private to it
// (doc 02 §7: frames optional — a flame has no normal), exactly as the sensor
// keeps its film frame private. A surface emitter works in the frame its
// normal gives it; a point light has no frame and needs none.
//
// The strategies consume the pieces separately, which is why the factorization
// is the contract and not an implementation detail:
//   - a light-subpath start samples position then direction and walks the
//     resulting Tangent;
//   - NEE samples the position only and builds its own direction by connect;
//   - emissive-hit samples nothing and calls `emitted` at the hit (a Hit IS a
//     CarrierPoint, so no translation layer exists).

import type { DecomposedMeasure } from '../../measure';
import type { CarrierPoint } from '../../geometry';
import type { Spectral4, SpectralSample } from '../../spectral';
import type { Tangent } from '../../propagator';

export interface Emitter {
  /** Step 1 — the measure over spots on the carrier, in area measure. The
   * carrier owns this (doc 05 §2); the emitter only presents it. */
  position(): DecomposedMeasure<CarrierPoint, 'area'>;
  /** Step 2 — the measure over leaving rays at `at`: based Tangents, in solid
   * angle. */
  direction(at: CarrierPoint, λ: SpectralSample): DecomposedMeasure<Tangent, 'solid-angle'>;
  /** How much — the emitted value leaving `at` along `w`. Its radiometric
   * reading follows the position stratum (the delta collapse, design/11 §4 in
   * the position slot): RADIANCE (per area per solid angle) when the position
   * part is smooth; INTENSITY (per solid angle — radiance × the position delta
   * collapsed) when it is an atom. Total: zero off the emitting side, no null
   * face (an emitter can always be asked). */
  emitted(at: CarrierPoint, w: Tangent, λ: SpectralSample): Spectral4;
}
