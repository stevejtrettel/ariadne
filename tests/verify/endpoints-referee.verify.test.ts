// The verification tier for endpoints (doc 04 §7's standing obligation — no
// sampler or density lands without its referee beside it). First principles,
// never the first attempt:
//
//   1. the GENERIC MEASURE REFEREE on the carrier position measure: χ² of the
//      quad sampler against its declared uniform density, triangle-selection
//      frequency against the area fractions, normalization;
//   2. the EMITTER ENERGY REFEREE: the emission estimator π·A·L_e identity
//      held over a full random sweep (position × direction);
//   3. χ² of the emitter's direction sampler against cosθ/π.
//
// The sensor's statistical referee (constant radiance field → constant film)
// needs the estimator×film pair and joins at Stage 3 (doc 02 §10); the pinhole
// is pinned by hand witnesses (tests/endpoints/) until then.
//
// Slow, statistical, CPU f64, run via `npm run verify`.

import { describe, expect, it } from 'vitest';

import { areaLight, pointLight } from '../../src/endpoints';
import { quadPositions } from '../../src/geometry';
import { ConstantSpectrum } from '../../src/spectral';
import type { SpectralSample } from '../../src/spectral';
import type { Point } from '../../src/propagator';

/** A small self-contained uniform stream (the project's generator has its own
 * referee — sampling-referee); the endpoint referee wants only clean U[0,1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function chiSquare(observed: readonly number[], expected: readonly number[]): number {
  let s = 0;
  for (let i = 0; i < observed.length; i++) s += (observed[i]! - expected[i]!) ** 2 / expected[i]!;
  return s;
}

const λ: SpectralSample = [500, 600, 700, 450];
const N = 200_000;

// The 2×3 rectangle in z = 0, front +z (areas 3 + 3, A = 6).
const rv: Point[] = [
  { x: 0, y: 0, z: 0 },
  { x: 2, y: 0, z: 0 },
  { x: 2, y: 3, z: 0 },
  { x: 0, y: 3, z: 0 },
];
const rect = quadPositions(rv[0]!, rv[1]!, rv[2]!, rv[3]!);

describe('verify: carrier position referee — normalization', () => {
  it('the quad position measure is a probability measure (total 1, AC only)', () => {
    expect(rect.total).toBeCloseTo(1, 12);
    expect(rect.atoms.length + rect.curves.length).toBe(0);
  });
});

describe('verify: carrier position referee — quad sampler vs uniform density (χ²)', () => {
  const rng = mulberry32(0xa8ea);
  const K = 16;
  const xBins = new Array<number>(K).fill(0);
  const yBins = new Array<number>(K).fill(0);
  for (let i = 0; i < N; i++) {
    const s = rect.sample(0, [rng(), rng()]);
    const p = s.point.position;
    xBins[Math.min(K - 1, Math.floor((p.x / 2) * K))]!++;
    yBins[Math.min(K - 1, Math.floor((p.y / 3) * K))]!++;
  }
  // 15 dof: mean 15, sd ~5.5; 40 is ~4.5 sd — a real defect, not noise.
  it('the x marginal is uniform', () => {
    expect(chiSquare(xBins, new Array<number>(K).fill(N / K))).toBeLessThan(40);
  });
  it('the y marginal is uniform', () => {
    expect(chiSquare(yBins, new Array<number>(K).fill(N / K))).toBeLessThan(40);
  });
});

describe('verify: carrier position referee — triangle selection follows area fractions', () => {
  it('a skew quad with area split 1:3 lands in the small triangle 25% of the time', () => {
    // (v0,v1,v2) = unit right triangle below the diagonal y = x (area 1/2);
    // (v0,v2,v3) with v3 = (−2,1,0) has area 3/2. s = 1/4, and the two are
    // separated by the y < x test.
    const skew = quadPositions(
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 1, y: 1, z: 0 },
      { x: -2, y: 1, z: 0 },
    );
    const rng = mulberry32(0x5e1c);
    let small = 0;
    for (let i = 0; i < N; i++) {
      const p = skew.sample(0, [rng(), rng()]).point.position;
      if (p.y < p.x) small++;
    }
    // Binomial sd at 1/4 is ~9.7e-4; ±5e-3 is ~5 sd.
    expect(small / N).toBeCloseTo(0.25, 2);
  });
});

describe('verify: emitter referee — area-light direction sampler vs cosθ/π (χ²)', () => {
  const light = areaLight(rect, new ConstantSpectrum(5));
  const at = rect.sample(0, [0.5, 0.5]).point;
  const rng = mulberry32(0xc051);
  const K = 16;
  const zBins = new Array<number>(K).fill(0);
  for (let i = 0; i < N; i++) {
    const s = light.direction(at, λ).sample(rng(), [rng(), rng()]);
    // The rect's outward normal is +z, so cosθ is the ray's ambient z.
    zBins[Math.min(K - 1, Math.floor(s.point.dir.z * K))]!++;
  }
  it('the cosθ marginal follows p(z) = 2z', () => {
    const expected = Array.from({ length: K }, (_, b) => N * (((b + 1) / K) ** 2 - (b / K) ** 2));
    expect(chiSquare(zBins, expected)).toBeLessThan(40);
  });
});

describe('verify: emitter referee — point-light direction sampler vs uniform sphere (χ²)', () => {
  const light = pointLight({ x: 1, y: 2, z: 3 }, new ConstantSpectrum(5));
  const at = light.position().sample(0, []).point;
  const rng = mulberry32(0x4b1d);
  const K = 16;
  const zBins = new Array<number>(K).fill(0);
  const phiBins = new Array<number>(K).fill(0);
  for (let i = 0; i < N; i++) {
    const s = light.direction(at, λ).sample(rng(), [rng(), rng()]);
    const d = s.point.dir;
    zBins[Math.min(K - 1, Math.floor(((d.z + 1) / 2) * K))]!++;
    const phi = Math.atan2(d.y, d.x) + Math.PI; // [0, 2π)
    phiBins[Math.min(K - 1, Math.floor((phi / (2 * Math.PI)) * K))]!++;
  }
  it('the z marginal is uniform on [−1, 1] (Archimedes)', () => {
    expect(chiSquare(zBins, new Array<number>(K).fill(N / K))).toBeLessThan(40);
  });
  it('the azimuth φ is uniform', () => {
    expect(chiSquare(phiBins, new Array<number>(K).fill(N / K))).toBeLessThan(40);
  });
});

describe('verify: emitter energy referee — the power identities', () => {
  it('area light: every full emission draw estimates π·A·L_e (importance sampling is exact)', () => {
    const Le = 5;
    const light = areaLight(rect, new ConstantSpectrum(Le));
    const rng = mulberry32(0xe019);
    const exact = Math.PI * 6 * Le;
    let sum = 0;
    for (let i = 0; i < 10_000; i++) {
      const p = rect.sample(0, [rng(), rng()]);
      const d = light.direction(p.point, λ).sample(rng(), [rng(), rng()]);
      // The rect's outward normal is +z, so cosθ is the ray's ambient z.
      const cos = d.point.dir.z;
      const estimate = (light.emitted(p.point, d.point, λ)[0] * cos) / (p.pdf! * d.pdf!);
      expect(estimate).toBeCloseTo(exact, 9); // per-sample, not just on average
      sum += estimate;
    }
    expect(sum / 10_000).toBeCloseTo(exact, 9);
  });

  it('point light: every full emission draw estimates 4π·I (the delta is categorical)', () => {
    const I = 5;
    const light = pointLight({ x: 1, y: 2, z: 3 }, new ConstantSpectrum(I));
    const rng = mulberry32(0x901e);
    const exact = 4 * Math.PI * I;
    for (let i = 0; i < 10_000; i++) {
      const p = light.position().sample(rng(), []);
      expect(p.component).toBe('atom'); // selection frequency: always the atom
      const d = light.direction(p.point, λ).sample(rng(), [rng(), rng()]);
      // No position pdf exists (atom, selectProb 1): estimate = I / p_ω.
      expect(light.emitted(p.point, d.point, λ)[0] / d.pdf!).toBeCloseTo(exact, 9);
    }
  });
});
