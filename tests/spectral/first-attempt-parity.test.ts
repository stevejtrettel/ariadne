// THE STAGE-1 ORACLE GATE for the spectral module (docs/architecture/
// 04-rewrite-plan.md §7): the wavelength map is an f32-specified decision
// input (design/06), so the new module must be bit-identical to the first attempt;
// spectra and CIE evaluation share f64 arithmetic and must agree exactly on
// the real data tables. First attempt imports are sanctioned in tests only.

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  heroWavelength,
  parseCieCsv,
  parseSpectraCsv,
  pathWavelengths,
  uniformDistribution,
  wavelengthPdfSum,
} from '../../src/spectral';
import {
  heroWavelength as firstAttemptHeroWavelength,
  parseCieCsv as firstAttemptParseCieCsv,
  parseSpectraCsv as firstAttemptParseSpectraCsv,
  pathWavelengths as firstAttemptPathWavelengths,
  uniformDistribution as firstAttemptUniformDistribution,
  wavelengthPdfSum as firstAttemptWavelengthPdfSum,
} from '../../first-attempt/src/spectral';

// The sample u is always a 24-bit value k·2⁻²⁴ (the sampling convention);
// sweep that grid plus its edges.
function* unitSweep(): Generator<number> {
  yield 0;
  yield (2 ** 24 - 1) * 2 ** -24; // the largest generatable value
  for (let k = 1; k < 2 ** 24; k += 65_537) yield k * 2 ** -24;
}

describe('first attempt gate: wavelength map bit-identity', () => {
  it('heroWavelength and pathWavelengths match the first attempt over the 24-bit grid', () => {
    for (const u of unitSweep()) {
      expect(Object.is(heroWavelength(u), firstAttemptHeroWavelength(u))).toBe(true);
      const ours = pathWavelengths(u);
      const firstAttempt = firstAttemptPathWavelengths(u);
      for (let lane = 0; lane < 4; lane++) {
        expect(Object.is(ours[lane], firstAttempt[lane])).toBe(true);
      }
    }
  });

  it('every emitted wavelength is f32-exact', () => {
    for (const u of unitSweep()) {
      for (const lambda of pathWavelengths(u)) {
        expect(Math.fround(lambda)).toBe(lambda);
      }
    }
  });

  it('the uniform distribution and MIS denominator agree with the first attempt', () => {
    for (const u of unitSweep()) {
      const lambda = heroWavelength(u);
      expect(uniformDistribution.pdf(lambda)).toBe(firstAttemptUniformDistribution.pdf(lambda));
      expect(
        Object.is(
          wavelengthPdfSum(uniformDistribution, u),
          firstAttemptWavelengthPdfSum(firstAttemptUniformDistribution, u),
        ),
      ).toBe(true);
    }
  });
});

describe('first attempt gate: spectra and CIE on the real tables', () => {
  const reflectanceCsv = readFileSync('data/cornell-box/reflectance.csv', 'utf8');
  const cieCsv = readFileSync('data/cie/CIE_xyz_1931_2deg.csv', 'utf8');

  it('tabulated reflectances evaluate identically to the first attempt', () => {
    const ours = parseSpectraCsv(reflectanceCsv);
    const firstAttempt = firstAttemptParseSpectraCsv(reflectanceCsv);
    expect([...ours.keys()]).toStrictEqual([...firstAttempt.keys()]);
    for (const name of ours.keys()) {
      const a = ours.get(name)!;
      const b = firstAttempt.get(name)!;
      for (let lambda = 350; lambda <= 840; lambda += 0.37) {
        expect(Object.is(a.at(lambda), b.at(lambda))).toBe(true);
      }
    }
  });

  it('the CIE observer evaluates identically to the first attempt', () => {
    const ours = parseCieCsv(cieCsv);
    const firstAttempt = firstAttemptParseCieCsv(cieCsv);
    for (let lambda = 350; lambda <= 840; lambda += 0.61) {
      expect(ours.at(lambda)).toStrictEqual(firstAttempt.at(lambda));
    }
  });
});
