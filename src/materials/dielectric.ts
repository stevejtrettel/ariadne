// Smooth dielectric (non-dispersive) — the two-atom occupant (design/11 §6):
// atoms at reflect(wo) and the refracted transmit(wo), with masses F and 1−F
// (F the unpolarized Fresnel reflectance — a *branching* probability, so it is
// the measure) and value `tint` on each. The estimator's fold (mass·value)/
// selectProb = (F·tint)/F = tint DERIVES the "Fresnel cancels in each lobe":
// the material writes mass = F, value = tint, never 1/F. Total internal
// reflection falls out as F = 1 (the transmit atom vanishes). Non-dispersive:
// one η for all lanes, so F is scalar (shared across the four).
//
// TransportMode (design/11 §7): the transmit weight carries the refraction η²
// asymmetry by subpath origin — `from-light` (radiance) ×ηrel², `from-camera`
// (importance) ×1/ηrel²; both written down, neither "bare". Reflection is
// origin-independent.

import { decomposedMeasure } from '../measure';
import type { Atom, DecomposedMeasure } from '../measure';
import type { LocalDir } from '../geometry';
import type { Spectrum } from '../spectral';
import { evalSpectral4, scaleSpectral4 } from '../spectral';
import type { Material } from './material';
import { reflectLocal } from './material';

/** Unpolarized Fresnel reflectance. cosI ≥ 0 on the incident side; etaRel =
 * η_transmitted / η_incident. Returns 1 under total internal reflection.
 * (pbrt-v4, "Specular Reflection and Transmission" — references/materials.md.) */
export function fresnelDielectric(cosI: number, etaRel: number): number {
  const sin2T = (1 - cosI * cosI) / (etaRel * etaRel);
  if (sin2T >= 1) return 1; // total internal reflection
  return fresnelFromCosines(cosI, Math.sqrt(1 - sin2T), etaRel);
}

function fresnelFromCosines(cosI: number, cosT: number, etaRel: number): number {
  const rParl = (etaRel * cosI - cosT) / (etaRel * cosI + cosT);
  const rPerp = (cosI - etaRel * cosT) / (cosI + etaRel * cosT);
  return (rParl * rParl + rPerp * rPerp) / 2;
}

/** The scattering facts at wo, computed once (one writer for sin²θ_t / F / the
 * transmit direction, so the measure and the weight can never drift). */
function facts(wo: LocalDir, eta: number): {
  F: number;
  etaRel: number;
  reflectDir: LocalDir;
  transmitDir: LocalDir | null;
} {
  const cosO = wo.z;
  const entering = cosO > 0;
  const etaRel = entering ? eta : 1 / eta; // η_transmitted / η_incident
  const cosI = Math.abs(cosO);
  const sin2T = (1 - cosI * cosI) / (etaRel * etaRel);
  const tir = sin2T >= 1;
  const cosT = tir ? 0 : Math.sqrt(1 - sin2T);
  const F = tir ? 1 : fresnelFromCosines(cosI, cosT, etaRel);
  const transmitDir: LocalDir | null = tir
    ? null
    : { x: -wo.x / etaRel, y: -wo.y / etaRel, z: -Math.sign(cosO) * cosT };
  return { F, etaRel, reflectDir: reflectLocal(wo), transmitDir };
}

export function dielectric(eta: number, tint: Spectrum): Material {
  const build = (wo: LocalDir): DecomposedMeasure<LocalDir, 'solid-angle'> => {
    const f = facts(wo, eta);
    const atoms: Atom<LocalDir>[] = [{ point: f.reflectDir, mass: f.F }];
    if (f.transmitDir) atoms.push({ point: f.transmitDir, mass: 1 - f.F });
    return decomposedMeasure({ atoms });
  };
  return {
    measure: (wo) => build(wo),
    sample(wo, λ, u, mode) {
      if (wo.z === 0) return null; // grazing: no sidedness
      const f = facts(wo, eta);
      const s = build(wo).sample(u.lobe, []);
      const tintV = evalSpectral4(tint, λ);
      if (s.index === 0) {
        return { kind: 'atom', wi: s.point, weight: tintV, lobe: 'reflect', uLobe: u.lobe, fresnelF: f.F };
      }
      // Transmission carries the refraction η² factor, by subpath origin (§7).
      const eta2 = f.etaRel * f.etaRel;
      const factor = mode === 'from-light' ? eta2 : 1 / eta2;
      return {
        kind: 'atom',
        wi: s.point,
        weight: scaleSpectral4(tintV, factor),
        lobe: 'transmit',
        uLobe: u.lobe,
        fresnelF: f.F,
      };
    },
    evaluate: () => null,
  };
}
