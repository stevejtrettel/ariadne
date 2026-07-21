// Stage-2 first attempt gate for the Euclidean propagator: our clean rewrite vs the
// first attempt's hastily-coded euclidean, over a fixed battery of point pairs. Not
// bit-exact by design — we compute spreading as dot(span, span) while the
// first attempt round-trips through distance², so the two agree only to ULPs (ours is
// the tighter value). Direction and length share the same operations and are
// effectively exact. A disagreement beyond the tolerance is a finding, not an
// automatic loss to the first attempt (walkthrough 2026-07-20). First attempt imports are
// sanctioned in tests only.

import { describe, expect, it } from 'vitest';

import { areaToSolidAngle, euclidean } from '../../src/propagator';
import type { Point, Vec3 } from '../../src/propagator';
import { euclidean as firstAttemptEuclidean } from '../../first-attempt/src/propagator';

const REL = 1e-12; // hugely above the sqrt round-trip's ~1 ulp (~2e-16 relative)

function relClose(a: number, b: number): boolean {
  return Math.abs(a - b) <= REL * Math.max(Math.abs(a), Math.abs(b), 1);
}

function vecClose(a: Vec3, b: Vec3): boolean {
  return relClose(a.x, b.x) && relClose(a.y, b.y) && relClose(a.z, b.z);
}

// Varied signs, magnitudes, and scales — including tiny and large separations.
const POINTS: Point[] = [
  { x: 0, y: 0, z: 0 },
  { x: 1, y: 0, z: 0 },
  { x: -3, y: 2, z: 5 },
  { x: 0.001, y: -0.002, z: 0.0005 },
  { x: 1e3, y: -2e3, z: 5e2 },
  { x: -1e-4, y: 1e-4, z: 0 },
  { x: 2.5, y: 2.5, z: -2.5 },
  { x: 7, y: -11, z: 13 },
];

const COS_THETAS = [1, 0.5, 0.1, 0.999, 0.02];

describe('first attempt parity: Euclidean connect', () => {
  it('agrees on multiplicity, direction, length, and spreading over the battery', () => {
    for (const a of POINTS) {
      for (const b of POINTS) {
        const ours = euclidean.connect(a, b);
        const theirs = firstAttemptEuclidean.connect(a, b);
        expect(ours.length).toBe(theirs.length);
        if (ours.length === 0) continue;

        const u = ours[0]!;
        const o = theirs[0]!;
        expect(vecClose(u.segment.tangent.dir, o.direction)).toBe(true);
        expect(vecClose(u.arrival.dir, o.arrivalDirection)).toBe(true);
        expect(relClose(u.segment.length, o.distance)).toBe(true);
        // first attempt exposes spreading only through areaToSolidAngle(1) = distance²
        expect(relClose(u.spreading, o.areaToSolidAngle(1))).toBe(true);
      }
    }
  });

  it('agrees on the area→solid-angle Jacobian across cosθ', () => {
    for (const a of POINTS) {
      for (const b of POINTS) {
        const ours = euclidean.connect(a, b);
        const theirs = firstAttemptEuclidean.connect(a, b);
        if (ours.length === 0) continue;
        const u = ours[0]!;
        const o = theirs[0]!;
        for (const cos of COS_THETAS) {
          expect(relClose(areaToSolidAngle(u.spreading, cos), o.areaToSolidAngle(cos))).toBe(true);
        }
      }
    }
  });
});
