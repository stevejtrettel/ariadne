// The slice's two materials: Lambertian diffuse (the continuous case) and a
// perfect mirror (the delta-marking test). The invariants live in the types:
// a sampled event is categorically 'continuous' (density with solid-angle
// measure, f and pdf kept separate) or 'delta' (no fictional density — a
// weight and a flag). See docs/overview/03 and design/05.

import type { Spectral4, Spectrum } from '../spectral';
import { evalSpectral4 } from '../spectral';
import type { Vec3 } from '../geometry/vec';
import { add, dot, orthonormalBasis, reflect, scale } from '../geometry/vec';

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
    };

export interface BsdfEvaluation {
  readonly f: Spectral4;
  /** Density that `sample` would have produced wi with, solid-angle measure —
   * the quantity MIS needs from the other strategy's point of view. */
  readonly pdf: number;
}

export interface Material {
  /** Sample an outgoing direction. wo points away from the surface, on the
   * `normal` side. Returns null for absorbed/invalid configurations. */
  sample(
    wo: Vec3,
    normal: Vec3,
    lambdas: readonly [number, number, number, number],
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
  constructor(private readonly albedo: Spectrum) {}

  sample(
    wo: Vec3,
    normal: Vec3,
    lambdas: readonly [number, number, number, number],
    u: readonly [number, number],
  ): BsdfSample | null {
    if (dot(wo, normal) <= 0) return null;
    // Cosine-weighted hemisphere sample via the concentric-free polar map:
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
  constructor(private readonly reflectance: Spectrum) {}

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
    };
  }

  evaluate(): null {
    return null;
  }
}
