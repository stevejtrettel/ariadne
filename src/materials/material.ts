// Chart-local scattering: what happens to light *at* a vertex, specified as the
// trichotomy-complete `DecomposedMeasure` on outgoing directions (doc 02 §6,
// design/11 §5). Materials work purely in `LocalDir` (a unit vector with z along
// the normal) and never see ambient coordinates — the `Frame` (geometry/) is the
// one ambient↔local crossing. In the local frame the arithmetic collapses:
// cosθ = w.z, reflect(w) = (−w.x, −w.y, w.z), the hemisphere test is w.z > 0.
//
// The layering (design/11 §4): the material presents its scattering *measure* as
// a scalar `DecomposedMeasure<LocalDir,'solid-angle'>` (masses, densities) and
// attaches the *spectral value* (f / weight) beside it. `sample`/`evaluate` are
// thin compositions of `measure()` with that value.

import type { Density } from '../measure';
import type { DecomposedMeasure } from '../measure';
import type { LocalDir } from '../geometry';
import type { Spectral4, SpectralSample } from '../spectral';

/**
 * Which end a subpath emanates from — a per-subpath fact, not per-path
 * (design/11 §7). It *is* the definition of the transported quantity unfolded:
 * `from-light` carries radiance (sourced at lights), `from-camera` carries
 * importance (sourced at the sensor). Governs the refraction η² value factor
 * (and, later, the shading-normal and fluorescence asymmetries); it is NOT the
 * reverse-density flag, which is a separate seam.
 */
export type TransportMode = 'from-camera' | 'from-light';

/** The reserved per-bounce sampling axes, as a value (design/11 §2): `lobe` is
 * the component selector, `u`/`v` the within-component draw. */
export interface BsdfAxes {
  readonly lobe: number;
  readonly u: number;
  readonly v: number;
}

/**
 * A drawn scattering event, tagged by its stratum letter (design/11 §4/§5). A
 * `smooth` sample keeps `f` and its `pdf` separate (MIS-usable); an `atom` (a
 * delta) carries only their finite product, the throughput `weight` — `f` and
 * `pdf` are individually infinite there and cannot be separated.
 */
export type BsdfSample =
  | {
      readonly kind: 'smooth';
      readonly wi: LocalDir;
      readonly f: Spectral4;
      readonly pdf: Density<'solid-angle'>;
    }
  | {
      readonly kind: 'atom';
      readonly wi: LocalDir;
      /** f·cos collapsed with the delta — the net spectral throughput. */
      readonly weight: Spectral4;
      /** Diagnostic identity for the path microscope (design/07); no arithmetic
       * consumes it. */
      readonly lobe: 'mirror' | 'reflect' | 'transmit';
      /** The lobe-selection comparands, when a stochastic choice was made
       * (the dielectric's selector value and Fresnel F); null for single-lobe. */
      readonly uLobe: number | null;
      readonly fresnelF: number | null;
    };

export interface Material {
  /** The chart-local scattering measure on outgoing directions at `wo` — the
   * scalar structure the referee runs against (design/11 §8). Delta-ness is this
   * measure's `density ≡ null` (design/11 §3), not a stored flag. */
  measure(wo: LocalDir, λ: SpectralSample): DecomposedMeasure<LocalDir, 'solid-angle'>;
  /** Draw an outgoing direction and attach its spectral value (design/11 §5).
   * Null for absorbed / invalid (e.g. back-face) configurations. */
  sample(wo: LocalDir, λ: SpectralSample, u: BsdfAxes, mode: TransportMode): BsdfSample | null;
  /** f and the AC pdf for a foreign `wi` (NEE/MIS). Null ⇔ delta — a delta BSDF
   * cannot be evaluated, only sampled (doc 02 §6); this null suppresses NEE at
   * specular vertices by type. */
  evaluate(
    wo: LocalDir,
    wi: LocalDir,
    λ: SpectralSample,
    mode: TransportMode,
  ): { f: Spectral4; pdf: Density<'solid-angle'> } | null;
}

/** Perfect specular reflection about the normal, in the local frame: flip the
 * tangential part, keep the normal component (design/11 §5). */
export function reflectLocal(w: LocalDir): LocalDir {
  return { x: -w.x, y: -w.y, z: w.z };
}
