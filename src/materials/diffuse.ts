// Lambertian diffuse — the absolutely-continuous occupant (design/11 §6): no
// atoms, no curves, an AC part with density cosθ/π (cosine-weighted hemisphere)
// and value f = ρ/π. `density ≢ null`, so it is derived *not* delta.

import { decomposedMeasure, density } from '../measure';
import type { AbsolutelyContinuous } from '../measure';
import type { LocalDir } from '../geometry';
import type { Spectral4, SpectralSample, Spectrum } from '../spectral';
import { evalSpectral4, scaleSpectral4 } from '../spectral';
import type { BsdfAxes, Material } from './material';

/** Cosine-weighted hemisphere: the polar map r = √u, φ = 2πv, z = √(1−u), with
 * density cosθ/π = z/π. The AC part shared by every diffuse instance (it is
 * wo- and λ-independent). */
const cosineHemisphere: AbsolutelyContinuous<LocalDir, 'solid-angle'> = {
  mass: 1,
  sample(within) {
    const u = within[0]!;
    const v = within[1]!;
    const r = Math.sqrt(u);
    const phi = 2 * Math.PI * v;
    const wi: LocalDir = { x: r * Math.cos(phi), y: r * Math.sin(phi), z: Math.sqrt(Math.max(0, 1 - u)) };
    return { point: wi, density: density<'solid-angle'>(wi.z / Math.PI) };
  },
  density(wi) {
    return density<'solid-angle'>(wi.z > 0 ? wi.z / Math.PI : 0);
  },
};

const measure = decomposedMeasure<LocalDir, 'solid-angle'>({ ac: cosineHemisphere });

/** Lambertian: f = ρ/π, cosine-weighted sampling (pdf = cosθ/π). */
export function diffuse(albedo: Spectrum): Material {
  const brdf = (λ: SpectralSample): Spectral4 => scaleSpectral4(evalSpectral4(albedo, λ), 1 / Math.PI);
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
