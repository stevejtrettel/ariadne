// The verification tier for materials (design/11 §8; doc 04 §7's standing
// obligation — no sampler or density lands without its referee beside it). Two
// flavors, both grounded in first principles, neither leaning on the first
// attempt:
//
//   1. the GENERIC MEASURE REFEREE (value-blind): χ² of a DecomposedMeasure's
//      sampler against its declared density, mass normalization, and — for
//      atoms — selection frequency against the masses. Runs on any instance.
//   2. the MATERIAL ENERGY REFEREE (needs the spectral value): the
//      directional-hemispherical reflectance ∫ f·cosθ dω + Σ atom weights ≤ 1
//      (white furnace), atoms and AC together.
//
// Slow, statistical, CPU f64, run via `npm run verify`.

import { describe, expect, it } from 'vitest';

import { diffuse, mirror, dielectric } from '../../src/materials';
import type { BsdfAxes } from '../../src/materials';
import { ConstantSpectrum } from '../../src/spectral';
import type { SpectralSample } from '../../src/spectral';
import type { LocalDir } from '../../src/geometry';

/** A small self-contained uniform stream; the project's generator has its own
 * referee (sampling-referee), so the material referee wants only clean U[0,1). */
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
const wo: LocalDir = { x: 0.3, y: -0.4, z: Math.sqrt(1 - 0.25) };

describe('verify: generic measure referee — normalization', () => {
  it('every present material scatters with total measure 1', () => {
    expect(diffuse(new ConstantSpectrum(0.5)).measure(wo, λ).total).toBeCloseTo(1, 12);
    expect(mirror(new ConstantSpectrum(0.9)).measure(wo, λ).total).toBeCloseTo(1, 12);
    expect(dielectric(1.5, new ConstantSpectrum(1)).measure(wo, λ).total).toBeCloseTo(1, 12);
  });
});

describe('verify: generic measure referee — diffuse sampler vs its density (χ²)', () => {
  const m = diffuse(new ConstantSpectrum(0.5));
  const rng = mulberry32(0xd1ff);
  const K = 16;
  const zBins = new Array<number>(K).fill(0);
  const phiBins = new Array<number>(K).fill(0);
  for (let i = 0; i < N; i++) {
    const s = m.sample(wo, λ, { lobe: rng(), u: rng(), v: rng() } as BsdfAxes, 'from-camera')!;
    if (s.kind !== 'smooth') throw new Error('diffuse must sample smooth');
    zBins[Math.min(K - 1, Math.floor(s.wi.z * K))]!++;
    const phi = Math.atan2(s.wi.y, s.wi.x) + Math.PI; // [0, 2π)
    phiBins[Math.min(K - 1, Math.floor((phi / (2 * Math.PI)) * K))]!++;
  }

  it('the cosθ marginal follows p(z) = 2z (cosine-weighted hemisphere)', () => {
    // Expected count in bin b: N·∫ 2z dz = N·(z_hi² − z_lo²).
    const expected = Array.from({ length: K }, (_, b) => N * (((b + 1) / K) ** 2 - (b / K) ** 2));
    // 15 dof: mean 15, sd ~5.5; 40 is ~4.5 sd — a real defect, not noise.
    expect(chiSquare(zBins, expected)).toBeLessThan(40);
  });

  it('the azimuth φ is uniform', () => {
    const expected = new Array<number>(K).fill(N / K);
    expect(chiSquare(phiBins, expected)).toBeLessThan(40);
  });
});

describe('verify: generic measure referee — dielectric lobe selection frequency', () => {
  it('reflect is chosen with frequency F (Fresnel), transmit with 1−F', () => {
    // Normal incidence, η = 1.5: F₀ = 0.04. The selector must pick reflect 4%.
    const glass = dielectric(1.5, new ConstantSpectrum(1));
    const down: LocalDir = { x: 0, y: 0, z: 1 };
    const rng = mulberry32(0xf00d);
    let reflect = 0;
    for (let i = 0; i < N; i++) {
      const s = glass.sample(down, λ, { lobe: rng(), u: 0, v: 0 } as BsdfAxes, 'from-camera')!;
      if (s.kind === 'atom' && s.lobe === 'reflect') reflect++;
    }
    // Binomial sd at F=0.04, N=2e5 is ~4.4e-4; 2 digits (±5e-3) is ~11 sd.
    expect(reflect / N).toBeCloseTo(0.04, 2);
  });
});

describe('verify: material energy referee — white furnace (∫ f·cosθ dω + Σ weights ≤ 1)', () => {
  it('diffuse: hemispherical reflectance equals its albedo ρ ≤ 1', () => {
    // Importance sampling is exact for Lambertian: f·cosθ/pdf ≡ ρ every sample.
    const rho = 0.7;
    const m = diffuse(new ConstantSpectrum(rho));
    const rng = mulberry32(0xa1be);
    let sum = 0;
    for (let i = 0; i < N; i++) {
      const s = m.sample(wo, λ, { lobe: rng(), u: rng(), v: rng() } as BsdfAxes, 'from-camera')!;
      if (s.kind !== 'smooth') throw new Error('smooth');
      sum += (s.f[0]! * s.wi.z) / s.pdf; // f·cosθ / pdf
    }
    const albedo = sum / N;
    expect(albedo).toBeCloseTo(rho, 6);
    expect(albedo).toBeLessThanOrEqual(1);
  });

  it('mirror: the single-atom throughput is its reflectance ≤ 1', () => {
    const refl = 0.9;
    const s = mirror(new ConstantSpectrum(refl)).sample(wo, λ, { lobe: 0.5, u: 0, v: 0 }, 'from-camera')!;
    if (s.kind !== 'atom') throw new Error('atom');
    expect(s.weight[0]).toBeCloseTo(refl, 12);
    expect(s.weight[0]).toBeLessThanOrEqual(1);
  });

  it('dielectric: the measure conserves (F + (1−F) = 1); the η² factor is transport, not loss', () => {
    // The lossless split is the energy statement for a clear dielectric; the
    // η² throughput asymmetry (from-camera < 1, from-light > 1) is radiance
    // non-conservation, pinned by the witness suite, not an energy leak.
    const dm = dielectric(1.5, new ConstantSpectrum(1)).measure(wo, λ);
    const massSum = dm.atoms.reduce((s, a) => s + a.mass, 0);
    expect(massSum).toBeCloseTo(1, 12);
  });
});
