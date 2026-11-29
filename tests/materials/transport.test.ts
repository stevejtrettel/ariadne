import { describe, expect, it } from 'vitest';
import { vec3 } from '../../src/geometry';
import {
  Dielectric,
  Lambertian,
  Mirror,
  bsdfSampleWeight,
  type BsdfContext,
  type BsdfSample,
  type Material,
} from '../../src/materials';
import { ConstantSpectrum } from '../../src/spectral';

const context: BsdfContext = {
  wo: vec3(0, 0, 1),
  normal: vec3(0, 0, 1),
  lambdas: [400, 500, 600, 700],
  transport: 'radiance',
};
const tint = { at: (lambda: number) => (lambda - 300) / 400 };
const lanes = [0.25, 0.5, 0.75, 1];

function atomic(sample: BsdfSample | null) {
  if (sample?.kind !== 'delta') throw new Error('Expected atomic scattering');
  return sample;
}

describe('material transport contract', () => {
  it('separates spectral scattering masses from scalar sampling probabilities in both operations', () => {
    const glass = new Dielectric(1.5, tint);
    for (const transport of ['radiance', 'power'] as const) {
      const reflection = atomic(glass.sample({ ...context, transport }, 0));
      const transmission = atomic(glass.sample({ ...context, transport }, 0.5));
      expect(reflection.probability).toBeCloseTo(0.04, 14);
      expect(transmission.probability).toBeCloseTo(0.96, 14);
      for (let lane = 0; lane < 4; lane++) {
        expect(reflection.scatteringMass[lane]).toBeCloseTo(lanes[lane]! * 0.04, 14);
        const factor = transport === 'radiance' ? 4 / 9 : 1;
        expect(transmission.scatteringMass[lane]).toBeCloseTo(lanes[lane]! * 0.96 * factor, 14);
      }
      // Reweight the two atoms with another full-support proposal. Expected
      // response must depend on the masses, not the algorithm's branch odds.
      for (const q of [0.1, 0.5, 0.9]) {
        const reflectedWeight = bsdfSampleWeight({ ...reflection, probability: q });
        const transmittedWeight = bsdfSampleWeight({ ...transmission, probability: 1 - q });
        for (let lane = 0; lane < 4; lane++) {
          expect(
            q * 3 * reflectedWeight[lane]! + (1 - q) * 7 * transmittedWeight[lane]!,
          ).toBeCloseTo(
            3 * reflection.scatteringMass[lane]! + 7 * transmission.scatteringMass[lane]!,
            12,
          );
        }
      }
    }
  });

  it('transport changes coefficients without changing sampled directions or probabilities', () => {
    const glass = new Dielectric(1.5, tint);
    for (const cosine of [1, 0.8, -0.8, -1]) {
      for (const u of [0, 0.5]) {
        const wo = vec3(Math.sqrt(1 - cosine ** 2), 0, cosine);
        const radiance = atomic(glass.sample({ ...context, wo, transport: 'radiance' }, u));
        const power = atomic(glass.sample({ ...context, wo, transport: 'power' }, u));
        expect(radiance.direction).toEqual(power.direction);
        expect(radiance.probability).toBe(power.probability);
        expect(radiance.lobe).toBe(power.lobe);
      }
    }
  });

  it('never divides a zero-probability atom at TIR or a matched interface', () => {
    for (const transport of ['radiance', 'power'] as const) {
      for (const u of [0, 0.5, 1 - Number.EPSILON]) {
        const tir = atomic(
          new Dielectric(1.5, tint).sample(
            {
              ...context,
              transport,
              wo: vec3(0.8, 0, -0.6),
            },
            u,
          ),
        );
        expect(tir.lobe).toBe('reflect');
        expect(tir.probability).toBe(1);
        expect(bsdfSampleWeight(tir)).toEqual(lanes);
        for (const cosine of [1, Math.fround(0.8), Math.fround(-0.6)]) {
          const wo = vec3(Math.sqrt(1 - cosine ** 2), 0, cosine);
          const matched = atomic(new Dielectric(1, tint).sample({ ...context, transport, wo }, u));
          expect(matched.lobe).toBe('transmit');
          expect(matched.probability).toBe(1);
          expect(matched.direction).toEqual(vec3(-wo.x, -wo.y, -wo.z));
          expect(bsdfSampleWeight(matched)).toEqual(lanes);
        }
      }
    }
  });

  it('diffuse sampling includes its cosine once and agrees with continuous evaluation', () => {
    const diffuse = new Lambertian(new ConstantSpectrum(0.6));
    for (const transport of ['radiance', 'power'] as const) {
      for (const u of [0, 0.25, 0.99]) {
        const c = { ...context, transport };
        const sample = diffuse.sample(c, 0.5, [u, 0.375]);
        if (sample?.kind !== 'continuous') throw new Error('Expected continuous sample');
        const evaluation = diffuse.evaluate(c, sample.direction)!;
        expect(sample.scatteringDensity).toEqual(evaluation.scatteringDensity);
        expect(sample.pdf).toBe(evaluation.pdf);
        for (const w of bsdfSampleWeight(sample)) expect(w).toBeCloseTo(0.6, 14);
      }
    }
  });

  it('mirror mass and sidedness remain explicit in both operations', () => {
    const mirror: Material = new Mirror(tint);
    for (const transport of ['radiance', 'power'] as const) {
      const c = { ...context, transport };
      const sample = atomic(mirror.sample(c, 0.5, [0.5, 0.5]));
      expect(sample.scatteringMass).toEqual(lanes);
      expect(sample.probability).toBe(1);
      expect(mirror.evaluate(c, sample.direction)).toBeNull();
      expect(mirror.sample({ ...c, wo: vec3(0, 0, -1) }, 0.5, [0.5, 0.5])).toBeNull();
    }
  });
});
