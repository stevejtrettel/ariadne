// A concrete CPU contract fixture, not a production mixture combinator.
// All Mirror parts reflect about the context's SAME geometric normal, so
// they share one atom by construction. No angular-equality test is involved.
import {
  Lambertian,
  Mirror,
  type BsdfContext,
  type BsdfEvaluation,
  type BsdfSample,
  type Material,
} from '../../../src/materials';
import { add, dot, orthonormalBasis, scale, type Vec3 } from '../../../src/geometry/vec';
import { ConstantSpectrum, type Spectral4 } from '../../../src/spectral';

export interface PhysicalPart {
  readonly weight: number;
  readonly material: Lambertian | Mirror;
}

export interface Proposal {
  readonly kind: 'cosine' | 'uniform' | 'mirror' | 'terminate';
  /** Unconditional branch probability, including any termination branch. */
  readonly probability: number;
}

type AtomicSample = Extract<BsdfSample, { kind: 'delta' }> & { readonly atom: symbol };
type MixedSample = Extract<BsdfSample, { kind: 'continuous' }> | AtomicSample;

const unitDiffuse = new Lambertian(new ConstantSpectrum(1));
const unitMirror = new Mirror(new ConstantSpectrum(1));

function sumInto(total: Spectral4, value: Spectral4, weight: number): void {
  for (let lane = 0; lane < 4; lane++) total[lane]! += weight * value[lane]!;
}

export class MixedMaterialFixture implements Material {
  readonly reflectionAtom = Symbol('reflection about this context normal');
  readonly delta: boolean;

  constructor(
    readonly parts: readonly PhysicalPart[],
    readonly proposals: readonly Proposal[],
  ) {
    if (parts.some((p) => !Number.isFinite(p.weight) || p.weight < 0)) {
      throw new Error('Physical weights must be finite and nonnegative');
    }
    if (
      proposals.some((p) => !Number.isFinite(p.probability) || p.probability < 0) ||
      Math.abs(proposals.reduce((sum, p) => sum + p.probability, 0) - 1) > 1e-12
    ) {
      throw new Error('Proposal probabilities must be nonnegative and sum to one');
    }
    this.delta = !parts.some((p) => p.weight > 0 && p.material instanceof Lambertian);
  }

  /** Full continuous evaluation, summing physical parts and proposals
   * independently. Mirror masses never enter these angular densities. */
  evaluate(context: BsdfContext, wi: Vec3): BsdfEvaluation | null {
    this.assertSupport(context);
    const cosine = dot(context.normal, wi);
    if (dot(context.wo, context.normal) <= 0 || cosine <= 0) return null;
    const f: Spectral4 = [0, 0, 0, 0];
    const scatteringDensity: Spectral4 = [0, 0, 0, 0];
    for (const part of this.parts) {
      if (!(part.material instanceof Lambertian)) continue;
      const value = part.material.evaluate(context, wi)!;
      sumInto(f, value.f, part.weight);
      sumInto(scatteringDensity, value.scatteringDensity, part.weight);
    }
    let pdf = 0;
    for (const proposal of this.proposals) {
      if (proposal.kind === 'cosine') pdf += (proposal.probability * cosine) / Math.PI;
      if (proposal.kind === 'uniform') pdf += proposal.probability / (2 * Math.PI);
    }
    return { f, scatteringDensity, pdf };
  }

  /** Fixture-only atomic query. The production Material interface does not
   * yet provide this operation for arbitrary components. The token names a
   * known construction in this context; it is not inferred from a lobe label. */
  evaluateAtom(context: BsdfContext, atom: symbol): AtomicSample | null {
    this.assertSupport(context);
    if (atom !== this.reflectionAtom) return null;
    const reflected = unitMirror.sample(context);
    if (reflected?.kind !== 'delta') return null;
    const scatteringMass: Spectral4 = [0, 0, 0, 0];
    for (const part of this.parts) {
      if (!(part.material instanceof Mirror)) continue;
      const value = part.material.sample(context);
      if (value?.kind === 'delta') sumInto(scatteringMass, value.scatteringMass, part.weight);
    }
    const probability = this.proposals.reduce(
      (sum, p) => sum + (p.kind === 'mirror' ? p.probability : 0),
      0,
    );
    return { ...reflected, atom, scatteringMass, probability };
  }

  sample(context: BsdfContext, uLobe: number, u: readonly [number, number]): MixedSample | null {
    this.assertSupport(context);
    if (dot(context.wo, context.normal) <= 0) return null;
    let cumulative = 0;
    const proposal = this.proposals.find((p) => {
      cumulative += p.probability;
      return uLobe < cumulative;
    });
    if (!proposal) throw new Error('Fixture sample coordinate outside the proposal partition');
    if (proposal.kind === 'terminate') return null;
    if (proposal.kind === 'mirror') return this.evaluateAtom(context, this.reflectionAtom);
    let direction: Vec3;
    if (proposal.kind === 'cosine') {
      const sampled = unitDiffuse.sample(context, 0, u);
      if (!sampled) return null;
      direction = sampled.direction;
    } else {
      // Uniform solid angle: z = cos(theta) uniform on [0,1], phi uniform.
      const z = 1 - u[0];
      const r = Math.sqrt(1 - z * z);
      const phi = 2 * Math.PI * u[1];
      const { t, b } = orthonormalBasis(context.normal);
      direction = add(
        add(scale(t, r * Math.cos(phi)), scale(b, r * Math.sin(phi))),
        scale(context.normal, z),
      );
    }
    const value = this.evaluate(context, direction);
    if (!value) return null;
    return {
      kind: 'continuous',
      direction,
      scatteringDensity: value.scatteringDensity,
      pdf: value.pdf,
    };
  }

  /** For these occupants, either continuous proposal covers the entire open
   * front hemisphere; all mirror proposals cover the one reflection atom.
   * Check every active spectral lane. This is not a generic support solver. */
  private assertSupport(context: BsdfContext): void {
    for (const part of this.parts) {
      if (part.weight === 0) continue;
      if (part.material instanceof Lambertian) {
        const value = part.material.evaluate(context, context.normal);
        if (
          value?.scatteringDensity.some((v) => v > 0) &&
          !this.proposals.some(
            (p) => (p.kind === 'cosine' || p.kind === 'uniform') && p.probability > 0,
          )
        )
          throw new Error('Proposal omits nonzero continuous scattering');
      } else {
        const value = part.material.sample(context);
        if (
          value?.kind === 'delta' &&
          value.scatteringMass.some((v) => v > 0) &&
          !this.proposals.some((p) => p.kind === 'mirror' && p.probability > 0)
        ) {
          throw new Error('Proposal omits a nonzero scattering atom');
        }
      }
    }
  }
}
