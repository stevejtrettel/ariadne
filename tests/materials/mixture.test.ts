import { describe, expect, it } from 'vitest';
import { vec3, type Vec3 } from '../../src/geometry/vec';
import {
  Lambertian,
  Mirror,
  bsdfSampleWeight,
  type BsdfContext,
  type BsdfSample,
} from '../../src/materials';
import type { Spectral4 } from '../../src/spectral';
import { MixedMaterialFixture, type Proposal } from './fixtures/mixed-material';

const rho = { at: (lambda: number) => lambda / 5 };
const r = { at: (lambda: number) => 1 - lambda / 10 };
const a = 3 / 8;
const parts = [
  { weight: a, material: new Lambertian(rho) },
  { weight: 1 - a, material: new Mirror(r) },
];
const baseContext: BsdfContext = {
  wo: vec3(0.6, 0, 0.8),
  normal: vec3(0, 0, 1),
  lambdas: [1, 2, 3, 4],
  transport: 'radiance',
};
// Nonconstant, positive response. Azimuthal term exercises the directions;
// its diffuse integral vanishes. Reflection is (-0.6, 0, 0.8), h = 1.52.
const response = (w: Vec3) => 1 + w.z ** 2 + 0.2 * w.x;

function continuous(sample: BsdfSample | null) {
  if (sample?.kind !== 'continuous') throw new Error('Expected continuous sample');
  return sample;
}
function atomic(sample: BsdfSample | null) {
  if (sample?.kind !== 'delta') throw new Error('Expected atomic sample');
  return sample;
}
function expectSpectrum(actual: Spectral4, expected: readonly number[]) {
  for (let lane = 0; lane < 4; lane++) expect(actual[lane]).toBeCloseTo(expected[lane]!, 12);
}

/** Integrate over the actual branch partition and its directional proposal.
 * Two Gauss nodes in z and four azimuths integrate the SUM of the weighted
 * estimators exactly for this response (the marginal proposals cancel,
 * leaving a polynomial of degree <= 3). This is deterministic quadrature,
 * not a statistical claim or an expectation using the returned pdf as truth.
 * The proposal laws used as quadrature weights are independently known:
 * cosine -> 2z dz, uniform -> dz; phi is uniform in both cases. */
function expectation(
  material: MixedMaterialFixture,
  context: BsdfContext,
  h: (w: Vec3) => number,
): Spectral4 {
  const total: Spectral4 = [0, 0, 0, 0];
  let left = 0;
  const accumulate = (sample: BsdfSample | null, probabilityWeight: number) => {
    if (!sample) return;
    const multiplier = bsdfSampleWeight(sample);
    for (let lane = 0; lane < 4; lane++)
      total[lane]! += probabilityWeight * h(sample.direction) * multiplier[lane]!;
  };
  for (const proposal of material.proposals) {
    const uLobe = left + proposal.probability / 2;
    left += proposal.probability;
    if (proposal.probability === 0) continue;
    if (proposal.kind === 'mirror' || proposal.kind === 'terminate') {
      accumulate(material.sample(context, uLobe, [0.5, 0.5]), proposal.probability);
      continue;
    }
    for (const z of [0.5 - 1 / Math.sqrt(12), 0.5 + 1 / Math.sqrt(12)]) {
      const u = proposal.kind === 'cosine' ? 1 - z * z : 1 - z;
      const densityZ = proposal.kind === 'cosine' ? 2 * z : 1;
      for (let phi = 0; phi < 4; phi++) {
        accumulate(
          material.sample(context, uLobe, [u, phi / 4]),
          (proposal.probability * densityZ * 0.5) / 4,
        );
      }
    }
  }
  return total;
}

for (const transport of ['radiance', 'power'] as const) {
  describe(`mixed material (${transport})`, () => {
    const context = { ...baseContext, transport };

    it.each([1 / 8, 1 / 2, 7 / 8])(
      'changing diffuse sampling probability to %s preserves the physical integral',
      (b) => {
        const mixed = new MixedMaterialFixture(parts, [
          { kind: 'cosine', probability: b },
          { kind: 'mirror', probability: 1 - b },
        ]);
        expect(mixed.delta).toBe(false);
        expectSpectrum(
          expectation(mixed, context, () => 1),
          context.lambdas.map((lambda) => a * rho.at(lambda) + (1 - a) * r.at(lambda)),
        );
        expectSpectrum(
          expectation(mixed, context, response),
          context.lambdas.map((lambda) => 1.5 * a * rho.at(lambda) + 1.52 * (1 - a) * r.at(lambda)),
        );
        const diffuse = continuous(mixed.sample(context, b / 2, [0.36, 0.25]));
        const mirror = atomic(mixed.sample(context, (1 + b) / 2, [0.36, 0.25]));
        expect(diffuse.pdf).toBeCloseTo((b * 0.8) / Math.PI, 14);
        expectSpectrum(
          diffuse.scatteringDensity,
          context.lambdas.map((lambda) => (a * rho.at(lambda) * 0.8) / Math.PI),
        );
        expect(mirror.probability).toBeCloseTo(1 - b, 14);
        expectSpectrum(
          mirror.scatteringMass,
          context.lambdas.map((lambda) => (1 - a) * r.at(lambda)),
        );
      },
    );

    it.each(['cosine', 'mirror'] as const)(
      'splitting one %s proposal into identical copies changes no returned coefficient or probability',
      (kind) => {
        const original = new MixedMaterialFixture(parts, [
          { kind: 'cosine', probability: 0.5 },
          { kind: 'mirror', probability: 0.5 },
        ]);
        const split = new MixedMaterialFixture(
          parts,
          kind === 'cosine'
            ? [
                { kind, probability: 0.25 },
                { kind, probability: 0.25 },
                { kind: 'mirror', probability: 0.5 },
              ]
            : [
                { kind: 'cosine', probability: 0.5 },
                { kind, probability: 0.25 },
                { kind, probability: 0.25 },
              ],
        );
        const before = original.sample(context, kind === 'cosine' ? 0.25 : 0.75, [0.36, 0.25])!;
        for (const uLobe of kind === 'cosine' ? [0.125, 0.375] : [0.625, 0.875]) {
          const after = split.sample(context, uLobe, [0.36, 0.25])!;
          expect(after.direction).toEqual(before.direction);
          expectSpectrum(bsdfSampleWeight(after), bsdfSampleWeight(before));
          if (before.kind === 'continuous') {
            expect(continuous(after).pdf).toBe(before.pdf);
            expectSpectrum(continuous(after).scatteringDensity, before.scatteringDensity);
          } else {
            expect(atomic(after).probability).toBe(before.probability);
            expectSpectrum(atomic(after).scatteringMass, before.scatteringMass);
          }
        }
        expectSpectrum(
          expectation(split, context, response),
          expectation(original, context, response),
        );
      },
    );

    it('sums different overlapping continuous proposals and physical components, regardless of the selected branch', () => {
      const mixed = new MixedMaterialFixture(
        [
          { weight: 0.25, material: new Lambertian(rho) },
          { weight: 0.375, material: new Lambertian(r) },
          { weight: 0.375, material: new Mirror(r) },
        ],
        [
          { kind: 'cosine', probability: 0.25 },
          { kind: 'uniform', probability: 0.375 },
          { kind: 'mirror', probability: 0.375 },
        ],
      );
      // Both maps produce the same direction with cosine 0.8, azimuth pi/2.
      for (const [uLobe, u] of [
        [0.125, 0.36],
        [0.4375, 0.2],
      ] as const) {
        const sample = continuous(mixed.sample(context, uLobe, [u, 0.25]));
        expect(sample.direction.z).toBeCloseTo(0.8, 14);
        expect(sample.pdf).toBeCloseTo((0.25 * 0.8 + 0.375 / 2) / Math.PI, 14);
        expectSpectrum(
          sample.scatteringDensity,
          context.lambdas.map(
            (lambda) => ((0.25 * rho.at(lambda) + 0.375 * r.at(lambda)) * 0.8) / Math.PI,
          ),
        );
        const evaluation = mixed.evaluate(context, sample.direction)!;
        expect(evaluation.pdf).toBe(sample.pdf);
        expectSpectrum(evaluation.scatteringDensity, sample.scatteringDensity);
      }
      expectSpectrum(
        expectation(mixed, context, response),
        context.lambdas.map(
          (lambda) =>
            1.5 * (0.25 * rho.at(lambda) + 0.375 * r.at(lambda)) + 1.52 * 0.375 * r.at(lambda),
        ),
      );
    });

    it('sums physical masses and proposal probabilities at one shared atom, excluding the continuous part', () => {
      const mixed = new MixedMaterialFixture(
        [
          { weight: 0.25, material: new Lambertian(rho) },
          { weight: 0.25, material: new Mirror(r) },
          { weight: 0.5, material: new Mirror(rho) },
        ],
        [
          { kind: 'cosine', probability: 0.375 },
          { kind: 'mirror', probability: 0.25 },
          { kind: 'mirror', probability: 0.375 },
        ],
      );
      for (const uLobe of [0.5, 0.8125]) {
        const sample = atomic(mixed.sample(context, uLobe, [0.5, 0.5]));
        expect(sample.probability).toBe(0.625);
        expectSpectrum(
          sample.scatteringMass,
          context.lambdas.map((lambda) => 0.25 * r.at(lambda) + 0.5 * rho.at(lambda)),
        );
        const densityAtAtom = mixed.evaluate(context, sample.direction)!;
        expect(densityAtAtom.pdf).toBeGreaterThan(0); // not an atomic probability!
        expect(mixed.evaluateAtom(context, mixed.reflectionAtom)).toMatchObject(sample);
      }
      // Even another token with the same descriptive label is not this atom.
      expect(
        mixed.evaluateAtom(context, Symbol('reflection about this context normal')),
      ).toBeNull();
      expectSpectrum(
        expectation(mixed, context, response),
        context.lambdas.map(
          (lambda) =>
            1.5 * 0.25 * rho.at(lambda) + 1.52 * (0.25 * r.at(lambda) + 0.5 * rho.at(lambda)),
        ),
      );
    });

    it('retains unconditional probabilities when the sampler sometimes terminates', () => {
      const mixed = new MixedMaterialFixture(parts, [
        { kind: 'cosine', probability: 0.25 },
        { kind: 'mirror', probability: 0.25 },
        { kind: 'terminate', probability: 0.5 },
      ]);
      expect(mixed.sample(context, 0.75, [0.5, 0.5])).toBeNull();
      expect(atomic(mixed.sample(context, 0.375, [0.5, 0.5])).probability).toBe(0.25);
      expectSpectrum(
        expectation(mixed, context, response),
        context.lambdas.map((lambda) => 1.5 * a * rho.at(lambda) + 1.52 * (1 - a) * r.at(lambda)),
      );
    });

    it('rejects proposals that omit nonzero scattering in any active wavelength lane', () => {
      for (const kind of ['cosine', 'mirror'] as const) {
        const mixed = new MixedMaterialFixture(parts, [{ kind, probability: 1 }]);
        expect(() => mixed.sample(context, 0.5, [0.5, 0.5])).toThrow(/omits/);
      }
      const onlyLastLane = new Mirror({ at: (lambda) => (lambda === 4 ? 1 : 0) });
      const mixed = new MixedMaterialFixture(
        [{ weight: 1, material: onlyLastLane }],
        [{ kind: 'cosine', probability: 1 }],
      );
      expect(() => mixed.sample(context, 0.5, [0.5, 0.5])).toThrow(/atom/);
    });
  });
}

describe('fixture proposal law', () => {
  it('branch frequencies and directional moments match the declared sampling law', () => {
    const proposals: Proposal[] = [
      { kind: 'cosine', probability: 0.125 },
      { kind: 'uniform', probability: 0.375 },
      { kind: 'mirror', probability: 0.25 },
      { kind: 'terminate', probability: 0.25 },
    ];
    const mixed = new MixedMaterialFixture(parts, proposals);
    const counts = { continuous: 0, delta: 0, terminate: 0 };
    for (let i = 0; i < 1024; i++) {
      const sample = mixed.sample(baseContext, (i + 0.5) / 1024, [0.25, 0.5]);
      counts[sample?.kind ?? 'terminate']++;
    }
    expect(counts).toEqual({ continuous: 512, delta: 256, terminate: 256 });
    for (const kind of ['cosine', 'uniform'] as const) {
      const pure = new MixedMaterialFixture([parts[0]!], [{ kind, probability: 1 }]);
      let meanZSquared = 0;
      for (let i = 0; i < 1024; i++) {
        const sample = continuous(pure.sample(baseContext, 0.5, [(i + 0.5) / 1024, 0.125]));
        meanZSquared += sample.direction.z ** 2 / 1024;
      }
      expect(meanZSquared).toBeCloseTo(kind === 'cosine' ? 0.5 : 1 / 3, 6);
    }
  });

  it('never samples zero-probability branches, even at the partition boundaries', () => {
    const mixed = new MixedMaterialFixture(parts, [
      { kind: 'mirror', probability: 0 },
      { kind: 'cosine', probability: 0.5 },
      { kind: 'terminate', probability: 0 },
      { kind: 'mirror', probability: 0.5 },
    ]);
    expect(continuous(mixed.sample(baseContext, 0, [0.25, 0.25])).pdf).toBeGreaterThan(0);
    for (const u of [0.5, 1 - Number.EPSILON]) {
      const sample = atomic(mixed.sample(baseContext, u, [0.25, 0.25]));
      expect(sample.probability).toBe(0.5);
      expect(bsdfSampleWeight(sample).every(Number.isFinite)).toBe(true);
    }
  });
});
