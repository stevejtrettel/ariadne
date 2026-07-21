// Perfect specular mirror — the single-atom occupant (design/11 §6): one atom at
// reflect(wo) with mass 1 (the only lobe, always selected — no branching), value
// = reflectance (the spectral attenuation lives in the value, §4). `density ≡
// null`, so it is derived delta.

import { decomposedMeasure } from '../measure';
import type { DecomposedMeasure } from '../measure';
import type { LocalDir } from '../geometry';
import type { Spectrum } from '../spectral';
import { evalSpectral4 } from '../spectral';
import type { Material } from './material';
import { reflectLocal } from './material';

export function mirror(reflectance: Spectrum): Material {
  const build = (wo: LocalDir): DecomposedMeasure<LocalDir, 'solid-angle'> =>
    decomposedMeasure({ atoms: [{ point: reflectLocal(wo), mass: 1 }] });
  return {
    measure: (wo) => build(wo),
    sample(wo, λ, u) {
      if (wo.z <= 0) return null; // opaque back face
      const s = build(wo).sample(u.lobe, []);
      return {
        kind: 'atom',
        wi: s.point,
        weight: evalSpectral4(reflectance, λ),
        lobe: 'mirror',
        uLobe: null,
        fresnelF: null,
      };
    },
    evaluate: () => null,
  };
}
