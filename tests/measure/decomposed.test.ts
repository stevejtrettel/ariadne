// Hand-derived witnesses for the generic DecomposedMeasure mechanics (design/11
// §1–§3): the two-level draw (one selector uniform over all components), atoms
// carrying no density, AC-only evaluation, and mass normalization. These pin
// the measure machinery independent of any occupant; the per-material samplers
// get their own χ² referees (verify tier).

import { describe, expect, it } from 'vitest';

import { decomposedMeasure, density } from '../../src/measure';
import type { AbsolutelyContinuous } from '../../src/measure';

/** A uniform AC part on [0, 1) with total probability `mass` (density ≡ mass, so
 * ∫₀¹ mass dx = mass — a self-consistent test instance). */
const uniformAC = (mass: number): AbsolutelyContinuous<number, 'solid-angle'> => ({
  mass,
  sample: (within) => ({ point: within[0]!, density: density<'solid-angle'>(mass) }),
  density: () => density<'solid-angle'>(mass),
});

describe('DecomposedMeasure: the selector (one uniform over all components)', () => {
  const twoAtoms = decomposedMeasure<string, 'solid-angle'>({
    atoms: [
      { point: 'a', mass: 0.3 },
      { point: 'b', mass: 0.7 },
    ],
  });

  it('sums the total mass', () => {
    expect(twoAtoms.total).toBeCloseTo(1, 12);
  });

  it('picks proportionally to mass, at the cumulative boundary', () => {
    expect(twoAtoms.sample(0.29, []).point).toBe('a'); // 0.29 < 0.3
    expect(twoAtoms.sample(0.31, []).point).toBe('b'); // 0.31 ≥ 0.3
    expect(twoAtoms.sample(0.0, []).point).toBe('a');
    expect(twoAtoms.sample(0.999, []).point).toBe('b');
  });

  it('reports the selection probability as mass / total', () => {
    expect(twoAtoms.sample(0.1, []).selectProb).toBeCloseTo(0.3, 12);
    expect(twoAtoms.sample(0.9, []).selectProb).toBeCloseTo(0.7, 12);
  });

  it('renormalizes when the total mass is < 1 (absorption deferred, §10)', () => {
    // masses 0.3 + 0.3 = 0.6; select maps into [0, 0.6), selectProb = mass/0.6.
    const lossy = decomposedMeasure<string, 'solid-angle'>({
      atoms: [
        { point: 'a', mass: 0.3 },
        { point: 'b', mass: 0.3 },
      ],
    });
    expect(lossy.total).toBeCloseTo(0.6, 12);
    expect(lossy.sample(0.49, []).point).toBe('a'); // 0.49·0.6 = 0.294 < 0.3
    expect(lossy.sample(0.51, []).point).toBe('b'); // 0.51·0.6 = 0.306 ≥ 0.3
    expect(lossy.sample(0.1, []).selectProb).toBeCloseTo(0.5, 12);
  });
});

describe('DecomposedMeasure: atoms are categorical (no density)', () => {
  const mirror = decomposedMeasure<string, 'solid-angle'>({ atoms: [{ point: 'r', mass: 1 }] });

  it('a sampled atom carries a null pdf and marks its component', () => {
    const s = mirror.sample(0.5, []);
    expect(s.component).toBe('atom');
    expect(s.pdf).toBeNull();
    expect(s.point).toBe('r');
  });

  it('density(·) is null everywhere — a delta measure', () => {
    expect(mirror.density('r')).toBeNull();
    expect(mirror.density('anything')).toBeNull();
  });
});

describe('DecomposedMeasure: the absolutely-continuous part', () => {
  const diffuseLike = decomposedMeasure<number, 'solid-angle'>({ ac: uniformAC(1) });

  it('samples the AC part, warping the within-axes to a point with its density', () => {
    const s = diffuseLike.sample(0.5, [0.42]);
    expect(s.component).toBe('smooth');
    expect(s.point).toBeCloseTo(0.42, 12);
    expect(s.pdf).toBeCloseTo(1, 12);
    expect(s.selectProb).toBeCloseTo(1, 12);
  });

  it('evaluates the AC density at a foreign point (the NEE/MIS question)', () => {
    expect(diffuseLike.density(0.3)).toBeCloseTo(1, 12);
  });
});

describe('DecomposedMeasure: a mixed measure (atom + AC)', () => {
  const mixed = decomposedMeasure<number, 'solid-angle'>({
    atoms: [{ point: -1, mass: 0.5 }],
    ac: uniformAC(0.5),
  });

  it('routes the selector: below the atom mass → atom, above → smooth', () => {
    expect(mixed.sample(0.2, [0.1]).component).toBe('atom'); // 0.2 < 0.5
    const smooth = mixed.sample(0.8, [0.1]); // 0.8 − 0.5 → into the AC part
    expect(smooth.component).toBe('smooth');
    expect(smooth.point).toBeCloseTo(0.1, 12);
  });

  it('density(·) returns the AC density only — the atom contributes nothing', () => {
    expect(mixed.density(0.3)).toBeCloseTo(0.5, 12);
  });
});

describe('DecomposedMeasure: unbuilt / degenerate cases', () => {
  it('sampling a curve throws — no curve occupant yet (§10)', () => {
    const withCurve = decomposedMeasure<number, 'solid-angle'>({ curves: [{ mass: 1 }] });
    expect(() => withCurve.sample(0.5, [0.1])).toThrow(/curve sampling has no occupant/);
  });

  it('a curve still counts toward the total mass (the selector accounts for it)', () => {
    const m = decomposedMeasure<number, 'solid-angle'>({
      atoms: [{ point: 0, mass: 0.5 }],
      curves: [{ mass: 0.5 }],
    });
    expect(m.total).toBeCloseTo(1, 12);
  });

  it('an empty measure throws', () => {
    expect(() => decomposedMeasure<number, 'solid-angle'>({}).sample(0.5, [])).toThrow(
      /empty measure/,
    );
  });
});
