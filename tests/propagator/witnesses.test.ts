// Hand-derived witnesses for the Euclidean propagator: what "correct" means,
// pinned by direct computation, independent of the first attempt (doc 04 §7's third
// net). These encode the contract properties of doc 02 §4.

import { describe, expect, it } from 'vitest';

import { areaToSolidAngle, euclidean } from '../../src/propagator';
import type { Connection, Point } from '../../src/propagator';

const A: Point = { x: 1, y: 2, z: 3 };
const B: Point = { x: 4, y: -6, z: 3 }; // span (3, −8, 0): |span|² = 73, |span| = √73

/** The single connection Euclidean must return for distinct points. */
function single(a: Point, b: Point): Connection {
  const cs = euclidean.connect(a, b);
  expect(cs).toHaveLength(1);
  return cs[0]!;
}

describe('Euclidean connect: the single straight line', () => {
  it('returns exactly one connection for distinct points', () => {
    expect(euclidean.connect(A, B)).toHaveLength(1);
  });

  it('returns none for coincident points', () => {
    expect(euclidean.connect(A, A)).toStrictEqual([]);
    expect(euclidean.connect(A, { ...A })).toStrictEqual([]);
  });

  it('the segment is based at the source, the arrival at the target', () => {
    const c = single(A, B);
    expect(c.segment.tangent.base).toBe(A);
    expect(c.arrival.base).toBe(B);
  });

  it('arrival direction equals departure direction (flat space does not bend)', () => {
    const c = single(A, B);
    expect(c.arrival.dir).toStrictEqual(c.segment.tangent.dir);
  });

  it('the departure direction is unit', () => {
    const { dir } = single(A, B).segment.tangent;
    expect(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z).toBeCloseTo(1, 12);
  });

  it('length is the Euclidean distance', () => {
    expect(single(A, B).segment.length).toBeCloseTo(Math.sqrt(73), 12);
  });
});

describe('spreading = |b − a|² (the geodesic-flow Jacobian determinant, Euclidean)', () => {
  it('equals the squared distance exactly', () => {
    expect(single(A, B).spreading).toBe(73); // 3² + 8² + 0², exact in f64
  });

  it('is symmetric: spreading(a→b) = spreading(b→a) (reciprocity)', () => {
    expect(single(A, B).spreading).toBe(single(B, A).spreading);
  });

  it('grows as distance²: doubling the separation quadruples spreading', () => {
    const o: Point = { x: 0, y: 0, z: 0 };
    const near = single(o, { x: 1, y: 0, z: 0 }).spreading;
    const far = single(o, { x: 2, y: 0, z: 0 }).spreading;
    expect(far).toBe(4 * near);
  });
});

describe('area → solid-angle Jacobian mint', () => {
  it('is spreading / cosθ (the r²/cosθ falloff, generalized)', () => {
    expect(areaToSolidAngle(73, 0.5)).toBe(146);
  });

  it('at cosθ = 1 the Jacobian is the raw spreading', () => {
    expect(areaToSolidAngle(73, 1)).toBe(73);
  });
});
