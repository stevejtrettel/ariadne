// Lambertian diffuse — the absolutely-continuous occupant (design/11 §6): no
// atoms, no curves, an AC part with density cosθ/π (cosine-weighted hemisphere)
// and value f = ρ/π. `density ≢ null`, so it is derived *not* delta.

import { decomposedMeasure, density } from '../measure';
import { cosineHemisphere } from '../geometry';
import type { LocalDir } from '../geometry';
import type { Spectral4, SpectralSample, Spectrum } from '../spectral';
import { evalSpectral4, scaleSpectral4 } from '../spectral';
import type { BsdfAxes, Material } from './material';

// The cosine-weighted AC part is geometry's (geometry/directions.ts) — shared
// with the area light's emission direction, one writer for the warp.
const measure = decomposedMeasure<LocalDir, 'solid-angle'>({ ac: cosineHemisphere });

/** Lambertian: f = ρ/π, cosine-weighted sampling (pdf = cosθ/π). */
export function diffuse(albedo: Spectrum): Material {
  const brdf = (λ: SpectralSample): Spectral4 =>
    scaleSpectral4(evalSpectral4(albedo, λ), 1 / Math.PI);
  return {
    measure: () => measure,
    sample(wo, λ, u: BsdfAxes) {
      if (wo.z <= 0) return null; // opaque back face
      const s = measure.sample(u.lobe, [u.u, u.v]);
      return { kind: 'smooth', wi: s.point, f: brdf(λ), pdf: s.pdf! };
    },
    evaluate(wo, wi, λ) {
      if (wo.z <= 0 || wi.z <= 0) return null;
      return { f: brdf(λ), pdf: density<'solid-angle'>(wi.z / Math.PI) };
    },
  };
}
