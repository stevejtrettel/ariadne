// Statistical quality gates for the hash generator, under fixed seeds so the
// tests are deterministic. These are sanity gates, not TestU01: pcg4d's deep
// quality is established by Jarzynski & Olano (JCGT 2020); these catch us
// breaking it in integration (bad key packing, lane misuse, truncation bugs).
import { describe, expect, it } from 'vitest';
import { HashProvider, bounceAxis, BounceSlot } from '../../src/sampling';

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

describe('sampling/statistics', () => {
  it('is uniform across samples at a fixed axis (chi-square, 64 bins)', () => {
    for (const axis of [0, 7, bounceAxis(3, BounceSlot.BsdfU)]) {
      const values = collect(N, (i) =>
        new HashProvider({ pixelX: 100, pixelY: 200, sampleIndex: i, seed: 42 }).value(axis),
      );
      // 63 degrees of freedom: mean 63, sd ~11.2; 130 is ~6 sd — a real defect,
      // not noise, at this N.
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
