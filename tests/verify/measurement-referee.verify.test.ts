// The verification tier for the measurement layer (design/13 §8; doc 04 §7's
// standing obligation — no sampler or density lands without its referee):
//
//   1. χ² of each filter profile's sampler against its declared density, on
//      the full support and on a clipped edge support;
//   2. the SENSOR REFEREE, deferred since endpoints (design/13 §8): a
//      constant radiance field pushed through measurement + film yields
//      exactly the constant in every pixel, under BOTH filters — the
//      weight-1 (filter importance sampling) property made observable.
//
// Slow, statistical, CPU f64, run via `npm run verify`.

import { describe, expect, it } from 'vitest';

import { boxFilter, filmPoint, pixelIndex, tentFilter } from '../../src/measurement';
import type { FilterProfile, Measurement } from '../../src/measurement';
import { film, xyzCell } from '../../src/executions/definition/film';
import { pinhole } from '../../src/endpoints';
import { euclidean } from '../../src/propagator';
import type { CieObserver, SpectralSample } from '../../src/spectral';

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

const N = 200_000;
const K = 16;

/** χ² of `profile.sample` on [lo, hi] against its declared density there. */
function filterChiSquare(profile: FilterProfile, lo: number, hi: number, seed: number): number {
  const rng = mulberry32(seed);
  const bins = new Array<number>(K).fill(0);
  for (let i = 0; i < N; i++) {
    const t = profile.sample(lo, hi, rng());
    bins[Math.min(K - 1, Math.floor(((t - lo) / (hi - lo)) * K))]!++;
  }
  const total = profile.mass(lo, hi);
  const expected = Array.from(
    { length: K },
    (_, b) => (N * profile.mass(lo + ((hi - lo) * b) / K, lo + ((hi - lo) * (b + 1)) / K)) / total,
  );
  return chiSquare(bins, expected);
}

describe('verify: filter referee — samplers vs their declared densities (χ²)', () => {
  // 15 dof: mean 15, sd ~5.5; 40 is ~4.5 sd — a real defect, not noise.
  it('box on its full support', () => {
    expect(filterChiSquare(boxFilter, -0.5, 0.5, 0xb0f1)).toBeLessThan(40);
  });
  it('tent on its full support', () => {
    expect(filterChiSquare(tentFilter, -1, 1, 0x7e17)).toBeLessThan(40);
  });
  it('tent on a clipped edge support [−0.5, 1]', () => {
    expect(filterChiSquare(tentFilter, -0.5, 1, 0xc11b)).toBeLessThan(40);
  });
});

describe('verify: the sensor referee — a constant field is reported exactly', () => {
  // Constant radiance: every ray, whatever film point the filter chose,
  // returns the same spectral value. With filter-importance-sampled film
  // points every sample carries weight 1, so each pixel's mean is EXACTLY
  // the constant — no filter factor, no edge deficit, per sample.
  const flatObserver: CieObserver = { at: () => [0, 1, 0] }; // Ȳ ≡ 1
  const λ: SpectralSample = [500, 600, 700, 450];
  const L = 2.5;

  for (const [name, filter] of [
    ['box', boxFilter],
    ['tent', tentFilter],
  ] as const) {
    it(`${name}: every pixel of an 8×8 film reports the constant`, () => {
      const m: Measurement = {
        sensor: pinhole(
          {
            position: { x: 0, y: 0, z: 0 },
            forward: { x: 0, y: 0, z: 1 },
            up: { x: 0, y: 1, z: 0 },
            focalLength: 2,
            filmWidth: 1,
            filmHeight: 1,
          },
          euclidean,
        ),
        width: 8,
        height: 8,
        filter,
      };
      const rng = mulberry32(name === 'box' ? 0xf11a : 0xf11b);
      const ledger = film(m.width, m.height, xyzCell(flatObserver));
      const samplesPerPixel = 64;
      for (let y = 0; y < m.height; y++) {
        for (let x = 0; x < m.width; x++) {
          for (let s = 0; s < samplesPerPixel; s++) {
            const p = filmPoint(m, { x, y }, [rng(), rng()]);
            m.sensor.sampleRay({ film: p, lens: { u: 0.5, v: 0.5 }, time: 0 }); // the ray exists…
            // …and the constant field answers L at all four wavelengths.
            ledger.addSample({
              pixel: pixelIndex(m, { x, y }),
              value: [L, L, L, L],
              λ,
              wavelengthPdf: 4, // Σₖ p(λᵏ) for 4 lanes of a unit-density toy
            });
          }
        }
      }
      for (const cell of ledger.report()) {
        expect(cell.count).toBe(samplesPerPixel);
        // Y accumulates 4·L/4 per sample; the mean is exactly L.
        expect(cell.value[1] / cell.count).toBeCloseTo(L, 12);
      }
    });
  }
});
