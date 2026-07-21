// The verification tier (owner-adjudicated 2026-07-20): slow, statistical,
// mathematical referee tests — CPU, f64, minutes-are-fine — run via
// `npm run verify`, not by the fast suite. Standing obligation from stage 2
// onward: no sampler or density lands without its referee landing beside it.
//
// First residents: the generator's statistical referees, quarried from
// first-attempt/tests/sampling/statistics.test.ts (verified first attempt suite). Sanity
// gates, not TestU01: pcg4d's deep quality is Jarzynski & Olano (JCGT 2020);
// these catch us breaking it in integration (bad key packing, truncation).

import { describe, expect, it } from 'vitest';

import { BounceSlot, HashProvider, bounceAxis } from '../../src/sampling';
import { pathWavelengths, uniformDistribution } from '../../src/spectral';

function collect(count: number, get: (i: number) => number): number[] {
  return Array.from({ length: count }, (_, i) => get(i));
}

function chiSquareUniform(values: number[], bins: number): number {
  const counts = new Array<number>(bins).fill(0);
  for (const v of values) counts[Math.min(bins - 1, Math.floor(v * bins))]!++;
  const expected = values.length / bins;
  return counts.reduce((s, c) => s + (c - expected) ** 2 / expected, 0);
}

function pearson(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i]! - ma) * (b[i]! - mb);
    da += (a[i]! - ma) ** 2;
    db += (b[i]! - mb) ** 2;
  }
  return num / Math.sqrt(da * db);
}

const N = 65_536;

describe('verify: generator statistics', () => {
  it('is uniform across samples at a fixed axis (chi-square, 64 bins)', () => {
    for (const axis of [0, 7, bounceAxis(3, BounceSlot.BsdfU)]) {
      const values = collect(N, (i) =>
        new HashProvider({ pixelX: 100, pixelY: 200, sampleIndex: i, seed: 42 }).value(axis),
      );
      // 63 degrees of freedom: mean 63, sd ~11.2; 130 is ~6 sd — a real
      // defect, not noise, at this N.
      expect(chiSquareUniform(values, 64)).toBeLessThan(130);
    }
  });

  it('is uniform across pixels at a fixed axis', () => {
    const values = collect(N, (i) =>
      new HashProvider({
        pixelX: i % 256,
        pixelY: Math.floor(i / 256),
        sampleIndex: 0,
        seed: 42,
      }).value(2),
    );
    expect(chiSquareUniform(values, 64)).toBeLessThan(130);
  });

  it('has the moments of U[0,1)', () => {
    const values = collect(N, (i) =>
      new HashProvider({ pixelX: 3, pixelY: 5, sampleIndex: i, seed: 7 }).value(0),
    );
    const mean = values.reduce((s, v) => s + v, 0) / N;
    const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / N;
    expect(mean).toBeCloseTo(0.5, 2);
    expect(variance).toBeCloseTo(1 / 12, 2);
  });

  it('keeps adjacent axes uncorrelated (the 2D-decision pairing)', () => {
    const u = bounceAxis(0, BounceSlot.BsdfU);
    const v = bounceAxis(0, BounceSlot.BsdfV);
    const us: number[] = [];
    const vs: number[] = [];
    for (let i = 0; i < N; i++) {
      const p = new HashProvider({ pixelX: 9, pixelY: 4, sampleIndex: i, seed: 3 });
      us.push(p.value(u));
      vs.push(p.value(v));
    }
    // |r| for independent uniforms at this N is ~N(0, 1/√N): 0.02 is ~5 sd.
    expect(Math.abs(pearson(us, vs))).toBeLessThan(0.02);
  });

  it('decorrelates seeds: two seeds give independent value streams', () => {
    const a = collect(N, (i) =>
      new HashProvider({ pixelX: 1, pixelY: 2, sampleIndex: i, seed: 1000 }).value(0),
    );
    const b = collect(N, (i) =>
      new HashProvider({ pixelX: 1, pixelY: 2, sampleIndex: i, seed: 1001 }).value(0),
    );
    expect(Math.abs(pearson(a, b))).toBeLessThan(0.02);
  });
});

describe('verify: spectral referee', () => {
  it('the uniform wavelength pdf integrates to 1 over the domain', () => {
    // Riemann sum at 0.1 nm; the pdf is constant so this is exact up to fp.
    let integral = 0;
    for (let lambda = 360.05; lambda < 830; lambda += 0.1) {
      integral += uniformDistribution.pdf(lambda) * 0.1;
    }
    expect(integral).toBeCloseTo(1, 6);
  });

  it('the rotated packet covers the domain uniformly (each lane is U[360,830])', () => {
    for (let lane = 0; lane < 4; lane++) {
      const values = collect(N, (i) => {
        const u = (i + 0.5) / N;
        return (pathWavelengths(u)[lane]! - 360) / 470;
      });
      expect(chiSquareUniform(values, 64)).toBeLessThan(130);
    }
  });
});
