// Hand-derived witnesses for the three material occupants (design/11 §6/§7):
// what "correct" means, pinned by direct computation independent of the first
// attempt (doc 04 §7). The statistical χ²/energy referees live in the verify
// tier; these pin the physics — the reflection law, Snell, Fresnel, the
// trichotomy marks, and the TransportMode η² formula on an atypical path.

import { describe, expect, it } from 'vitest';

import { diffuse, mirror, dielectric, fresnelDielectric, reflectLocal } from '../../src/materials';
import type { BsdfAxes } from '../../src/materials';
import { ConstantSpectrum } from '../../src/spectral';
import type { SpectralSample } from '../../src/spectral';
import type { LocalDir } from '../../src/geometry';

const λ: SpectralSample = [500, 600, 700, 450];
const axes = (lobe: number, u = 0.5, v = 0.5): BsdfAxes => ({ lobe, u, v });
/** A representative upper-hemisphere outgoing direction (wo.z > 0). */
const wo: LocalDir = (() => {
  const d = { x: 0.3, y: -0.4, z: Math.sqrt(1 - 0.09 - 0.16) };
  return d;
})();

describe('diffuse (Lambertian) — the AC occupant', () => {
  const m = diffuse(new ConstantSpectrum(0.5));

  it('f = ρ/π and pdf = cosθ/π', () => {
    const wi: LocalDir = { x: 0, y: 0, z: 1 };
    const e = m.evaluate(wo, wi, λ, 'from-camera')!;
    expect(e.f[0]).toBeCloseTo(0.5 / Math.PI, 12);
    expect(e.pdf).toBeCloseTo(1 / Math.PI, 12); // cosθ = wi.z = 1
  });

  it('samples the upper hemisphere with cosine density, f = ρ/π', () => {
    const s = m.sample(wo, λ, axes(0), 'from-camera')!;
    expect(s.kind).toBe('smooth');
    if (s.kind !== 'smooth') return;
    expect(s.wi.z).toBeGreaterThan(0);
    expect(Math.hypot(s.wi.x, s.wi.y, s.wi.z)).toBeCloseTo(1, 12);
    expect(s.pdf).toBeCloseTo(s.wi.z / Math.PI, 12);
    expect(s.f[0]).toBeCloseTo(0.5 / Math.PI, 12);
  });

  it('is not delta — its measure has a density everywhere on the hemisphere', () => {
    expect(m.measure(wo, λ).density({ x: 0, y: 0, z: 1 })).toBeCloseTo(1 / Math.PI, 12);
  });

  it('abstains on the back face (opaque)', () => {
    const back: LocalDir = { x: 0, y: 0, z: -1 };
    expect(m.sample(back, λ, axes(0), 'from-camera')).toBeNull();
    expect(m.evaluate(back, { x: 0, y: 0, z: 1 }, λ, 'from-camera')).toBeNull();
    expect(m.evaluate(wo, back, λ, 'from-camera')).toBeNull();
  });
});

describe('mirror — the single-atom occupant', () => {
  const m = mirror(new ConstantSpectrum(0.9));

  it('samples the reflection direction: flip tangential, keep normal', () => {
    const s = m.sample(wo, λ, axes(0.5), 'from-camera')!;
    expect(s.kind).toBe('atom');
    if (s.kind !== 'atom') return;
    expect(s.wi).toStrictEqual(reflectLocal(wo));
    expect(s.wi).toStrictEqual({ x: -wo.x, y: -wo.y, z: wo.z });
    expect(s.weight[0]).toBeCloseTo(0.9, 12);
    expect(s.lobe).toBe('mirror');
  });

  it('is delta — evaluate is null and its measure has no density', () => {
    expect(m.evaluate(wo, reflectLocal(wo), λ, 'from-camera')).toBeNull();
    expect(m.measure(wo, λ).density(reflectLocal(wo))).toBeNull();
  });

  it('abstains on the back face', () => {
    expect(m.sample({ x: 0, y: 0, z: -1 }, λ, axes(0.5), 'from-camera')).toBeNull();
  });
});

describe('dielectric — the two-atom occupant', () => {
  const glass = dielectric(1.5, new ConstantSpectrum(1));

  it('Fresnel at normal incidence is ((η−1)/(η+1))²', () => {
    expect(fresnelDielectric(1, 1.5)).toBeCloseTo((0.5 / 2.5) ** 2, 12); // 0.04
  });

  it('total internal reflection: F = 1 past the critical angle (from inside)', () => {
    // From inside, etaRel = 1/1.5; critical cosI ≈ 0.745. cosI = 0.5 is beyond it.
    expect(fresnelDielectric(0.5, 1 / 1.5)).toBe(1);
    // And just inside the surface it still transmits.
    expect(fresnelDielectric(0.99, 1 / 1.5)).toBeLessThan(1);
  });

  it('transmits straight through at normal incidence', () => {
    const down: LocalDir = { x: 0, y: 0, z: 1 };
    const s = glass.sample(down, λ, axes(0.5), 'from-camera')!; // 0.5 > F=0.04 → transmit
    expect(s.kind).toBe('atom');
    if (s.kind !== 'atom') return;
    expect(s.lobe).toBe('transmit');
    expect(s.wi.x).toBeCloseTo(0, 12);
    expect(s.wi.y).toBeCloseTo(0, 12);
    expect(s.wi.z).toBeCloseTo(-1, 12); // straight through, to the far side
  });

  it("obeys Snell's law: |wi_tangential| = |wo_tangential| / η", () => {
    const s = glass.sample(wo, λ, axes(0.5), 'from-camera')!;
    if (s.kind !== 'atom' || s.lobe !== 'transmit') throw new Error('expected transmit');
    const woTan = Math.hypot(wo.x, wo.y);
    const wiTan = Math.hypot(s.wi.x, s.wi.y);
    expect(wiTan).toBeCloseTo(woTan / 1.5, 12);
    expect(Math.hypot(s.wi.x, s.wi.y, s.wi.z)).toBeCloseTo(1, 12); // unit
  });

  it('carries two Fresnel-weighted atoms (masses F, 1−F), both delta', () => {
    const dm = glass.measure(wo, λ);
    expect(dm.atoms).toHaveLength(2);
    expect(dm.atoms[0]!.mass + dm.atoms[1]!.mass).toBeCloseTo(1, 12);
    expect(dm.density(wo)).toBeNull(); // delta
    expect(glass.evaluate(wo, reflectLocal(wo), λ, 'from-camera')).toBeNull();
  });

  it('under TIR carries a single reflect atom of mass 1', () => {
    const inside: LocalDir = { x: 0.8, y: 0, z: -0.6 }; // from inside, cosI = 0.6 → TIR
    const dm = glass.measure(inside, λ);
    expect(dm.atoms).toHaveLength(1);
    expect(dm.atoms[0]!.mass).toBeCloseTo(1, 12);
  });
});

describe('TransportMode: the refraction η² factor on an atypical path (design/11 §7)', () => {
  // A single, uncancelled transmission — the only configuration that can see the
  // factor, since it telescopes to 1 over any closed enter/exit pair.
  const glass = dielectric(1.5, new ConstantSpectrum(1)); // clear tint = 1
  const down: LocalDir = { x: 0, y: 0, z: 1 }; // entering: ηrel = 1.5

  const transmit = (mode: 'from-camera' | 'from-light') => {
    const s = glass.sample(down, λ, axes(0.5), mode)!; // 0.5 > F → transmit
    if (s.kind !== 'atom' || s.lobe !== 'transmit') throw new Error('expected transmit');
    return s.weight[0];
  };

  it('from-camera (importance) transmission carries 1/ηrel²', () => {
    expect(transmit('from-camera')).toBeCloseTo(1 / 1.5 ** 2, 12); // 1/2.25 ≈ 0.444
  });

  it('from-light (radiance) transmission carries ηrel²', () => {
    expect(transmit('from-light')).toBeCloseTo(1.5 ** 2, 12); // 2.25
  });

  it('the two modes are reciprocals — their product is 1 (telescopes on a closed pair)', () => {
    expect(transmit('from-camera') * transmit('from-light')).toBeCloseTo(1, 12);
  });

  it('reflection is origin-independent (no η factor)', () => {
    const refl = (mode: 'from-camera' | 'from-light') => {
      const s = glass.sample(down, λ, axes(0.01), mode)!; // 0.01 < F=0.04 → reflect
      if (s.kind !== 'atom' || s.lobe !== 'reflect') throw new Error('expected reflect');
      return s.weight[0];
    };
    expect(refl('from-camera')).toBeCloseTo(1, 12);
    expect(refl('from-light')).toBeCloseTo(1, 12);
  });
});
