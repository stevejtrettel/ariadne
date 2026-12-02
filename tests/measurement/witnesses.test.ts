// Hand-derived witnesses for the measurement layer (design/13 §8): the two
// filter profiles' closed forms, the grid's two maps and their mutual
// consistency, the tent partition of unity, edge-pixel clipping, and the
// film's cell/count discipline. The statistical χ² referees live in the
// verify tier.

import { describe, expect, it } from 'vitest';

import { boxFilter, cover, filmPoint, pixelIndex, tentFilter } from '../../src/measurement';
import type { Contribution, Measurement } from '../../src/measurement';
import { film, xyzCell } from '../../src/executions/definition/film';
import { pinhole } from '../../src/endpoints';
import { euclidean } from '../../src/propagator';
import type { CieObserver, SpectralSample } from '../../src/spectral';

const λ: SpectralSample = [500, 600, 700, 450];

const sensor = pinhole(
  {
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 0, y: 0, z: 1 },
    up: { x: 0, y: 1, z: 0 },
    focalLength: 2,
    filmWidth: 1,
    filmHeight: 1,
  },
  euclidean,
);
const boxed = (w: number, h: number): Measurement => ({
  sensor,
  width: w,
  height: h,
  filter: boxFilter,
});
const tented = (w: number, h: number): Measurement => ({
  sensor,
  width: w,
  height: h,
  filter: tentFilter,
});

describe('filter profiles — closed forms, hand-derived', () => {
  it('box: uniform on the cell, mass = width, never clips', () => {
    expect(boxFilter.density(0.3)).toBe(1);
    expect(boxFilter.density(0.6)).toBe(0);
    expect(boxFilter.mass(-0.5, 0.5)).toBeCloseTo(1, 12);
    expect(boxFilter.sample(-0.5, 0.5, 0.25)).toBeCloseTo(-0.25, 12);
  });

  it('tent: density 1−|t|, CDF branches invert exactly', () => {
    expect(tentFilter.density(0.25)).toBeCloseTo(0.75, 12);
    expect(tentFilter.density(-0.25)).toBeCloseTo(0.75, 12);
    expect(tentFilter.mass(-1, 1)).toBeCloseTo(1, 12);
    expect(tentFilter.mass(-1, 0)).toBeCloseTo(0.5, 12);
    // u = 0.125 on the full support: target 0.125 ≤ ½ → t = √(0.25) − 1.
    expect(tentFilter.sample(-1, 1, 0.125)).toBeCloseTo(-0.5, 12);
    expect(tentFilter.sample(-1, 1, 0.5)).toBeCloseTo(0, 12);
    // The clipped edge draw: [−0.5, 1] has mass 1 − 0.125 = 0.875.
    expect(tentFilter.mass(-0.5, 1)).toBeCloseTo(0.875, 12);
    const t = tentFilter.sample(-0.5, 1, 0);
    expect(t).toBeCloseTo(-0.5, 12); // u = 0 lands on the clip's lower edge
  });
});

describe('the grid — filmPoint (asking) and cover (answering backwards)', () => {
  it('box filmPoint is the first attempt’s uniform-in-cell jitter, exactly', () => {
    // Pixel (1,2) on a 4×4 grid, u2 = (0.25, 0.75): offset (−0.25, +0.25)
    // from the center (1.5, 2.5) → film ((1.25)/4, (2.75)/4).
    const p = filmPoint(boxed(4, 4), { x: 1, y: 2 }, [0.25, 0.75]);
    expect(p.u).toBeCloseTo(1.25 / 4, 12);
    expect(p.v).toBeCloseTo(2.75 / 4, 12);
  });

  it('box cover: exactly one pixel, weight 1', () => {
    const m = boxed(4, 4);
    const c = cover(m, { u: 1.25 / 4, v: 2.75 / 4 });
    expect(c).toHaveLength(1);
    expect(c[0]!.pixel).toBe(pixelIndex(m, { x: 1, y: 2 }));
    expect(c[0]!.weight).toBeCloseTo(1, 12);
  });

  it('tent cover overlaps neighbors and its interior weights sum to 1 (partition of unity)', () => {
    const m = tented(8, 8);
    // Film point at (3.8, 4.3) in pixel units — interior, off-center both axes.
    const c = cover(m, { u: 3.8 / 8, v: 4.3 / 8 });
    expect(c.length).toBe(4); // two pixels per axis: genuine overlap
    const total = c.reduce((s, e) => s + e.weight, 0);
    expect(total).toBeCloseTo(1, 12);
    // Hand-check one entry: pixel (3,4): offsets (3.8−3.5, 4.3−4.5) →
    // weights (1−0.3)(1−0.2) = 0.7·0.8 (interior masses are 1).
    const at34 = c.find((e) => e.pixel === pixelIndex(m, { x: 3, y: 4 }))!;
    expect(at34.weight).toBeCloseTo(0.7 * 0.8, 12);
  });

  it('tent edge pixels clip: film points stay on the film, weights renormalize', () => {
    const m = tented(4, 4);
    // Corner pixel (0,0): footprint clipped to [−0.5, 1] each axis.
    for (const u2 of [
      [0, 0],
      [0.5, 0.5],
      [0.999, 0.999],
    ] as const) {
      const p = filmPoint(m, { x: 0, y: 0 }, u2);
      expect(p.u).toBeGreaterThanOrEqual(0);
      expect(p.v).toBeGreaterThanOrEqual(0);
      expect(p.u).toBeLessThanOrEqual(1);
      expect(p.v).toBeLessThanOrEqual(1);
    }
    // A point inside the corner cell weights the corner by density/clippedMass.
    const c = cover(m, { u: 0.3 / 4, v: 0.3 / 4 });
    const corner = c.find((e) => e.pixel === 0)!;
    expect(corner.weight).toBeCloseTo((0.8 / 0.875) * (0.8 / 0.875), 12); // offset −0.2 each axis
  });

  it('filmPoint and cover agree: a sampled point’s cover includes its pixel', () => {
    const m = tented(8, 8);
    const pix = { x: 5, y: 2 };
    const p = filmPoint(m, pix, [0.3, 0.8]);
    const entry = cover(m, p).find((e) => e.pixel === pixelIndex(m, pix));
    expect(entry).toBeDefined();
    expect(entry!.weight).toBeGreaterThan(0);
  });
});

describe('the film — cells fold, counts follow the discipline', () => {
  /** A fake observer with X̄ = 1, Ȳ = 0, Z̄ = 0 at every wavelength: the fold
   * arithmetic becomes hand-checkable (X accumulates Σ lanes / pdf). */
  const flatObserver: CieObserver = { at: () => [1, 0, 0] };
  const contribution = (pixel: number, value: number, wavelengthPdf = 1): Contribution => ({
    pixel,
    value: [value, value, value, value],
    λ,
    wavelengthPdf,
  });

  it('addSample folds and counts; splat folds uncounted; countWave counts all', () => {
    const f = film(2, 1, xyzCell(flatObserver));
    f.addSample(contribution(0, 1)); // X += 4 (four lanes of 1), count 1
    f.splat(contribution(1, 0.5)); //   X += 2, uncounted
    f.countWave(); //                   both counts +1
    const r = f.report();
    expect(r[0]!.value[0]).toBeCloseTo(4, 12);
    expect(r[0]!.count).toBe(2);
    expect(r[1]!.value[0]).toBeCloseTo(2, 12);
    expect(r[1]!.count).toBe(1);
  });

  it('the wavelength-pdf division happens per contribution (design/04 seam)', () => {
    const f = film(1, 1, xyzCell(flatObserver));
    f.addSample(contribution(0, 1, 2)); // X += 4/2
    expect(f.report()[0]!.value[0]).toBeCloseTo(2, 12);
  });
});
