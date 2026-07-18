// The slice's materials: Lambertian diffuse (the continuous case), a perfect
// mirror (the delta-marking test), and the smooth dielectric (the interface's
// third occupant — the lobe decision's first consumer). The invariants live
// in the types: a sampled event is categorically 'continuous' (density with
// solid-angle measure, f and pdf kept separate) or 'delta' (no fictional
// density — a weight and a flag). See docs/overview/03, design/05, and
// docs/references/materials.md for the dielectric's prior art.

import type { Spectral4, Spectrum } from '../spectral';
import { evalSpectral4, scaleSpectral4 } from '../spectral';
import type { Vec3 } from '../geometry/vec';
import { add, dot, negate, orthonormalBasis, reflect, scale } from '../geometry/vec';

export type BsdfSample =
  | {
      readonly kind: 'continuous';
      readonly direction: Vec3;
      /** BSDF value f(wo, wi) per lane, sr⁻¹. */
      readonly f: Spectral4;
      /** Density of `direction` in solid-angle measure, sr⁻¹. */
      readonly pdf: number;
    }
  | {
      readonly kind: 'delta';
      readonly direction: Vec3;
      /** The full throughput factor of the delta interaction (f·cos collapsed
       * with the delta — dimensionless), per lane. */
      readonly weight: Spectral4;
      /** Which delta lobe fired — diagnostic identity for the path
       * transcript (design/07); no arithmetic consumes it. */
      readonly lobe: 'mirror' | 'reflect' | 'transmit';
      /** The lobe-selection comparands, when a stochastic lobe choice was
       * made (the dielectric's u < F): the exact values compared. Null for
       * single-lobe materials. */
      readonly uLobe: number | null;
      readonly fresnelF: number | null;
    };

export interface BsdfEvaluation {
  readonly f: Spectral4;
  /** Density that `sample` would have produced wi with, solid-angle measure —
   * the quantity MIS needs from the other strategy's point of view. */
  readonly pdf: number;
}

export interface Material {
  /** The delta mark at type level (design/07 amendment): true when every
   * lobe is delta, i.e. the material cannot be connected to (evaluate is
   * categorically null). Lets connection strategies gate before computing
   * a connection, mirroring the GPU's material-kind check. */
  readonly delta: boolean;
  /** Sample an outgoing direction. wo points away from the surface; materials
   * decide their own sidedness (the dielectric accepts arrivals from either
   * side). `uLobe` is the lobe-selection sample (the `BsdfLobe` axis of
   * design/01, consumed here for the first time); single-lobe materials
   * ignore it. Returns null for absorbed/invalid configurations. */
  sample(
    wo: Vec3,
    normal: Vec3,
    lambdas: readonly [number, number, number, number],
    uLobe: number,
    u: readonly [number, number],
  ): BsdfSample | null;
  /** Evaluate f and pdf for a given wi (light sampling needs this). Null for
   * delta materials — a delta BSDF cannot be evaluated, only sampled, and the
   * type says so instead of returning a fictional density. */
  evaluate(
    wo: Vec3,
    wi: Vec3,
    normal: Vec3,
    lambdas: readonly [number, number, number, number],
  ): BsdfEvaluation | null;
}

/** Lambertian: f = ρ/π, cosine-weighted sampling, pdf = cosθ/π. */
export class Lambertian implements Material {
  readonly delta = false;
  constructor(readonly albedo: Spectrum) {}

  sample(
    wo: Vec3,
    normal: Vec3,
    lambdas: readonly [number, number, number, number],
    _uLobe: number,
    u: readonly [number, number],
  ): BsdfSample | null {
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
    const cosTheta = dot(direction, normal);
    if (cosTheta <= 0) return null;
    const rho = evalSpectral4(this.albedo, lambdas);
    return {
      kind: 'continuous',
      direction,
      f: [rho[0] / Math.PI, rho[1] / Math.PI, rho[2] / Math.PI, rho[3] / Math.PI],
      pdf: cosTheta / Math.PI,
    };
  }

  evaluate(
    wo: Vec3,
    wi: Vec3,
    normal: Vec3,
    lambdas: readonly [number, number, number, number],
  ): BsdfEvaluation | null {
    if (dot(wo, normal) <= 0 || dot(wi, normal) <= 0) return null;
    const rho = evalSpectral4(this.albedo, lambdas);
    return {
      f: [rho[0] / Math.PI, rho[1] / Math.PI, rho[2] / Math.PI, rho[3] / Math.PI],
      pdf: dot(wi, normal) / Math.PI,
    };
  }
}

/** Perfect specular mirror: a delta event, marked categorically. */
export class Mirror implements Material {
  readonly delta = true;
  constructor(readonly reflectance: Spectrum) {}

  sample(
    wo: Vec3,
    normal: Vec3,
    lambdas: readonly [number, number, number, number],
  ): BsdfSample | null {
    if (dot(wo, normal) <= 0) return null;
    return {
      kind: 'delta',
      direction: reflect(wo, normal),
      weight: evalSpectral4(this.reflectance, lambdas),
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
  const sin2T = (1 - cosThetaI * cosThetaI) / (etaRel * etaRel);
  const cosT = Math.sqrt(Math.max(0, 1 - sin2T));
  return add(scale(negate(wo), 1 / etaRel), scale(n, cosThetaI / etaRel - cosT));
}

/**
 * Smooth dielectric (non-dispersive): reflection with probability F,
 * transmission with 1−F — after which the Fresnel factor cancels in each
 * lobe's weight, so "the Fresnel factor manifests in the relative proportion
 * of reflected and transmitted rays" (pbrt-v4). Both lobes are delta events;
 * total internal reflection falls out as F = 1. Transmission carries the
 * radiance-transport factor 1/η_rel² (pbrt's TransportMode::Radiance), which
 * cancels exactly over closed enter/exit pairs — the only case our scenes
 * produce; the roulette-variance etaScale accumulator is deferred (design/05,
 * reserved-lane note). Non-dispersive: one η for all lanes, so the geometry
 * stays wavelength-shared and design/04's collapse seam never fires.
 */
export class Dielectric implements Material {
  readonly delta = true;
  constructor(
    /** η inside / η outside (e.g. 1.5 for glass in air). */
    readonly eta: number,
    /** Multiplied into both lobes; clear glass is a constant 1. */
    readonly tint: Spectrum,
  ) {}

  sample(
    wo: Vec3,
    normal: Vec3,
    lambdas: readonly [number, number, number, number],
    uLobe: number,
  ): BsdfSample | null {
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
        weight: tint,
        lobe: 'reflect',
        uLobe,
        fresnelF: F,
      };
    }
    return {
      kind: 'delta',
      direction: refractDirection(wo, n, cosI, etaRel),
      weight: scaleSpectral4(tint, 1 / (etaRel * etaRel)),
      lobe: 'transmit',
      uLobe,
      fresnelF: F,
    };
  }

  evaluate(): null {
    return null;
  }
}
