// The measure algebra (docs/architecture/02-component-architecture.md §3):
// property tests for the closed operation set, plus compile-time checks that
// the brands police assignment.

import { describe, expect, it } from 'vitest';

import { convert, density, jacobian, ratio } from '../../src/measure';
import type { Density, Jacobian } from '../../src/measure';

describe('measure algebra', () => {
  it('convert follows the value convention Density<T> = Density<F> · J', () => {
    // Doc 02 §3: the area-direction mint is |cosθ|/spreading.
    const pOmega = density<'solid-angle'>(0.25);
    const cosTheta = 0.8;
    const spreading = 4.0; // Euclidean ℓ² at ℓ = 2
    const toArea = jacobian<'solid-angle', 'area'>(cosTheta / spreading);
    const pArea = convert(pOmega, toArea);
    expect(pArea).toBeCloseTo((0.25 * 0.8) / 4.0, 15);
  });

  it('a round trip through reciprocal Jacobians is the identity (up to fp)', () => {
    const p = density<'solid-angle'>(0.7311);
    const j = 0.8 / 4.0;
    const there = convert(p, jacobian<'solid-angle', 'area'>(j));
    const back = convert(there, jacobian<'area', 'solid-angle'>(1 / j));
    expect(back).toBeCloseTo(p, 12);
  });

  it('ratio is the plain quotient of same-measure densities', () => {
    const a = density<'area'>(0.6);
    const b = density<'area'>(0.2);
    expect(ratio(a, b)).toBeCloseTo(3, 15);
  });

  it('brands police assignment at compile time', () => {
    const pOmega = density<'solid-angle'>(0.5);
    const pArea = density<'area'>(0.5);
    const toArea = jacobian<'solid-angle', 'area'>(1);

    // @ts-expect-error — cannot compare densities in different measures
    ratio(pOmega, pArea);
    // @ts-expect-error — cannot convert with a Jacobian whose From measure differs
    convert(pArea, toArea);
    // @ts-expect-error — a raw number is not a Density
    ratio(0.5, pArea);

    // The failures above are the test; keep the values alive.
    expect(pOmega + pArea + toArea).toBeGreaterThan(0);
  });

  it('documented honesty: arithmetic strips the brand and compiles', () => {
    // This is the stated enforcement gap of doc 02 §3 (closed by the
    // type-aware lint rule when it lands): the product of two densities is
    // a plain number, not a typed density. The test records the fact so a
    // future "fix" cannot silently change the algebra's semantics.
    const a = density<'area'>(0.5);
    const b = density<'area'>(0.5);
    const stripped: number = a * b;
    expect(stripped).toBe(0.25);
  });
});

// Compile-time-only checks that the exported types keep their variance.
type _AssertDensityIsNumber = Density<'area'> extends number ? true : never;
type _AssertJacobianIsNumber = Jacobian<'area', 'solid-angle'> extends number ? true : never;
const _densityIsNumber: _AssertDensityIsNumber = true;
const _jacobianIsNumber: _AssertJacobianIsNumber = true;
void _densityIsNumber;
void _jacobianIsNumber;
