// The wavelength sampling distribution seam (design/04): a pure-function pair
// behind which the uniform first occupant can be swapped for an
// importance-sampled visible-sensitivity distribution (the sech²-at-538nm form
// both pbrt-v4 and Mitsuba 3 use — closed forms recorded in
// docs/references/spectral.md) without touching addressing, replay, or the
// estimator contract.
//
// Quarried from first-attempt/src/spectral/distribution.ts per
// docs/architecture/04-rewrite-plan.md §5.

import { LAMBDA_MAX, LAMBDA_MIN, heroWavelength, pathWavelengths } from './wavelengths';

/**
 * A distribution over the visible range. `sample` maps a unit sample to a
 * wavelength (f32-exact, per the bit-identical-wavelengths convention);
 * `pdf` evaluates the density — with respect to wavelength measure in nm⁻¹
 * (a density is meaningless without its measure) — at any wavelength, which
 * the spectral MIS denominator Σₖ p(λᵏ) requires.
 */
export interface SpectralDistribution {
  sample(u: number): number;
  pdf(lambda: number): number;
}

/** The first occupant: uniform over [360, 830]. */
export const uniformDistribution: SpectralDistribution = {
  sample: heroWavelength,
  pdf(lambda: number): number {
    return lambda >= LAMBDA_MIN && lambda <= LAMBDA_MAX ? 1 / (LAMBDA_MAX - LAMBDA_MIN) : 0;
  },
};

/**
 * The spectral MIS denominator Σₖ p(λᵏ) over the path's wavelength set
 * (Wilkie et al. 2014 eq. 11, specialized to wavelength-independent path
 * sampling — exact for the whole committed roadmap, see design/05). Computed
 * through the seam rather than hard-coded so a distribution swap and the
 * future dispersion bookkeeping need no estimator changes.
 */
export function wavelengthPdfSum(distribution: SpectralDistribution, u: number): number {
  return pathWavelengths(u).reduce((sum, lambda) => sum + distribution.pdf(lambda), 0);
}
