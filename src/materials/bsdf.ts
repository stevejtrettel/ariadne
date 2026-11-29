// The slice's materials: Lambertian diffuse (the continuous case), a perfect
// mirror (the delta-marking test), and the smooth dielectric (the interface's
// third occupant — the lobe decision's first consumer). The invariants live
// in the types: a sampled event is categorically 'continuous' (density with
// solid-angle measure, scattering density and pdf kept separate) or 'delta'
// (scattering mass and sampling probability, no fictional angular density).
// See design/11 and docs/references/materials.md for the dielectric's derivation.

import type { Spectral4, Spectrum } from '../spectral';
import { evalSpectral4, scaleSpectral4 } from '../spectral';
import type { Vec3 } from '../geometry/vec';
import { add, dot, negate, orthonormalBasis, reflect, scale } from '../geometry/vec';

/** The operation being estimated, not the geometric direction of a ray.
 * See design/11 for the single-interface derivation. */
export type Transport = 'radiance' | 'power';

export interface BsdfContext {
  /** Direction toward the previous vertex, pointing away from the surface. */
  readonly wo: Vec3;
  readonly normal: Vec3;
  readonly lambdas: readonly [number, number, number, number];
  readonly transport: Transport;
}

export type BsdfSample =
  | {
      readonly kind: 'continuous';
      readonly direction: Vec3;
      /** k = f * abs(n·direction), relative to solid angle, per lane.
       * The cosine is already included. */
      readonly scatteringDensity: Spectral4;
      /** Full sampling density in solid-angle measure, sr⁻¹. */
      readonly pdf: number;
    }
  | {
      readonly kind: 'delta';
      readonly direction: Vec3;
      /** Mass of the scattering operation at this atomic direction, per lane. */
      readonly scatteringMass: Spectral4;
      /** Full sampling probability of this atom (not a solid-angle density). */
      readonly probability: number;
      /** Diagnostic branch identity, separate from the outcome probability. */
      readonly lobe: 'mirror' | 'reflect' | 'transmit';
      readonly uLobe: number | null;
      readonly fresnelF: number | null;
    };

/** dK/dP at the sampled outcome. No extra cosine applies to either case. */
export function bsdfSampleWeight(sample: BsdfSample): Spectral4 {
  return sample.kind === 'continuous'
    ? scaleSpectral4(sample.scatteringDensity, 1 / sample.pdf)
    : scaleSpectral4(sample.scatteringMass, 1 / sample.probability);
}

export interface BsdfEvaluation {
  /** Conventional continuous BSDF value, without the cosine. */
  readonly f: Spectral4;
  /** k = f * abs(n·wi), the continuous scattering density. */
  readonly scatteringDensity: Spectral4;
  /** Full density with which sample would produce wi, relative to solid angle. */
  readonly pdf: number;
}

export interface Material {
  /** True when all scattering is atomic. */
  readonly delta: boolean;
  /** Sample a continuation in the specified operation. Materials own
   * sidedness. Null is a termination outcome, never implicit conditioning. */
  sample(context: BsdfContext, uLobe: number, u: readonly [number, number]): BsdfSample | null;
  /** Evaluate the continuous part only. Atomic masses are reported by sample;
   * null here does not mean that an atomic scattering measure is zero. */
  evaluate(context: BsdfContext, wi: Vec3): BsdfEvaluation | null;
}

/** Lambertian: f = ρ/π, cosine-weighted sampling, pdf = cosθ/π. */
export class Lambertian implements Material {
  readonly delta = false;
  constructor(readonly albedo: Spectrum) {}

  sample(context: BsdfContext, _uLobe: number, u: readonly [number, number]): BsdfSample | null {
    const { wo, normal } = context;
    if (dot(wo, normal) <= 0) return null;
    // Cosine-weighted hemisphere sample via the polar map:
    // r = √u₁, φ = 2πu₂ — pdf = cosθ/π.
    const r = Math.sqrt(u[0]);
    const phi = 2 * Math.PI * u[1];
    const { t, b } = orthonormalBasis(normal);
    const direction = add(
      add(scale(t, r * Math.cos(phi)), scale(b, r * Math.sin(phi))),
      scale(normal, Math.sqrt(Math.max(0, 1 - u[0]))),
    );
    const evaluation = this.evaluate(context, direction);
    if (evaluation === null) return null;
    return {
      kind: 'continuous',
      direction,
      scatteringDensity: evaluation.scatteringDensity,
      pdf: evaluation.pdf,
    };
  }

  evaluate({ wo, normal, lambdas }: BsdfContext, wi: Vec3): BsdfEvaluation | null {
    if (dot(wo, normal) <= 0 || dot(wi, normal) <= 0) return null;
    const f = scaleSpectral4(evalSpectral4(this.albedo, lambdas), 1 / Math.PI);
    return {
      f,
      scatteringDensity: scaleSpectral4(f, dot(wi, normal)),
      pdf: dot(wi, normal) / Math.PI,
    };
  }
}

/** Perfect specular mirror: a delta event, marked categorically. */
export class Mirror implements Material {
  readonly delta = true;
  constructor(readonly reflectance: Spectrum) {}

  sample({ wo, normal, lambdas }: BsdfContext): BsdfSample | null {
    if (dot(wo, normal) <= 0) return null;
    return {
      kind: 'delta',
      direction: reflect(wo, normal),
      scatteringMass: evalSpectral4(this.reflectance, lambdas),
      probability: 1,
      lobe: 'mirror',
      uLobe: null,
      fresnelF: null,
    };
  }

  evaluate(): null {
    return null;
  }
}

/** Unpolarized Fresnel reflectance for a smooth dielectric. cosThetaI ≥ 0 on
 * the incident side; etaRel = η_transmitted / η_incident. Returns 1 under
 * total internal reflection. (pbrt-v4, "Specular Reflection and
 * Transmission" — docs/references/materials.md.) */
export function fresnelDielectric(cosThetaI: number, etaRel: number): number {
  // No optical boundary. Avoid a roundoff reflection that uLobe = 0 could select.
  if (etaRel === 1) return 0;
  const sin2T = (1 - cosThetaI * cosThetaI) / (etaRel * etaRel);
  if (sin2T >= 1) return 1;
  const cosT = Math.sqrt(1 - sin2T);
  const rParl = (etaRel * cosThetaI - cosT) / (etaRel * cosThetaI + cosT);
  const rPerp = (cosThetaI - etaRel * cosT) / (cosThetaI + etaRel * cosT);
  return (rParl * rParl + rPerp * rPerp) / 2;
}

/** Refracted direction via Snell's law. `n` faces the incident side
 * (dot(wo, n) = cosThetaI ≥ 0); caller guarantees no total internal
 * reflection. */
export function refractDirection(wo: Vec3, n: Vec3, cosThetaI: number, etaRel: number): Vec3 {
  if (etaRel === 1) return negate(wo);
  const sin2T = (1 - cosThetaI * cosThetaI) / (etaRel * etaRel);
  const cosT = Math.sqrt(Math.max(0, 1 - sin2T));
  return add(scale(negate(wo), 1 / etaRel), scale(n, cosThetaI / etaRel - cosT));
}

/** Smooth, non-dispersive dielectric. Snell and Fresnel determine the same
 * directions and branch probabilities in both operations. Transmission mass
 * is tint*(1-F)/etaWalk² for radiance, tint*(1-F) for power (design/11).
 * etaWalk = n_next/n_previous along the constructed walk. */
export class Dielectric implements Material {
  readonly delta = true;
  constructor(
    /** η inside / η outside (e.g. 1.5 for glass in air). */
    readonly eta: number,
    /** Multiplied into both lobes; clear glass is a constant 1. */
    readonly tint: Spectrum,
  ) {}

  sample({ wo, normal, lambdas, transport }: BsdfContext, uLobe: number): BsdfSample | null {
    const cosO = dot(wo, normal);
    if (cosO === 0) return null;
    const entering = cosO > 0;
    const n = entering ? normal : negate(normal);
    const etaRel = entering ? this.eta : 1 / this.eta;
    const cosI = Math.abs(cosO);
    const F = fresnelDielectric(cosI, etaRel);
    const tint = evalSpectral4(this.tint, lambdas);
    if (uLobe < F) {
      return {
        kind: 'delta',
        direction: reflect(wo, n),
        scatteringMass: scaleSpectral4(tint, F),
        probability: F,
        lobe: 'reflect',
        uLobe,
        fresnelF: F,
      };
    }
    return {
      kind: 'delta',
      direction: refractDirection(wo, n, cosI, etaRel),
      scatteringMass: scaleSpectral4(
        tint,
        transport === 'radiance' ? (1 - F) / (etaRel * etaRel) : 1 - F,
      ),
      probability: 1 - F,
      lobe: 'transmit',
      uLobe,
      fresnelF: F,
    };
  }

  evaluate(): null {
    return null;
  }
}
