// The Euclidean propagator occupant: straight lines, unique connections,
// distance² spread. The degenerate case that makes the general vocabulary look
// like overkill — which is exactly why the vocabulary is enforced here first
// (doc 02 §4). f64 definition math, derived from the definition and
// cross-checked against the first attempt within tolerance (not copied: the first attempt
// was hastily coded, so a clean derivation is the more trustworthy definition,
// and any disagreement beyond ULP noise is a finding — walkthrough 2026-07-20).

import type { Connection, ErrorBound, Point, Propagator, Tangent, Vec3 } from '../propagator';

// Private Euclidean ambient arithmetic: these *are* the flat metric (a sum of
// squares). A curved occupant carries its own, so they stay local here.
function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

// One axis of the self-intersection offset, f32-specified (doc 06). The true
// surface is within relative·|p| + absolute of the computed p (ErrorBound); we
// nudge this axis along the normal component by that amount, computed in f32 so
// both runtimes agree on the spawn origin.
function offsetAxis(p: number, n: number, bound: ErrorBound): number {
  const pf = Math.fround(p);
  const nf = Math.fround(n);
  const magnitude = Math.fround(Math.fround(bound.relative * Math.abs(pf)) + bound.absolute);
  return Math.fround(pf + Math.fround(nf * magnitude));
}

export const euclidean: Propagator = {
  connect(a: Point, b: Point): readonly Connection[] {
    const span = sub(b, a);
    // spreading = |b − a|² directly (a sum of squares) — the exact area factor.
    // Deliberately not sqrt(...)²: the first attempt round-trips through distance and
    // we do not, so the two agree only to ULPs, and ours is the tighter value.
    const spreading = dot(span, span);
    if (spreading === 0) return []; // coincident: no direction, no connection
    const length = Math.sqrt(spreading);
    const dir = scale(span, 1 / length); // unit direction of travel
    return [
      {
        segment: { tangent: { base: a, dir }, length },
        arrival: { base: b, dir }, // flat space does not bend: arrival = departure
        spreading,
      },
    ];
  },

  displace(p: Point, along: Tangent, clearance: ErrorBound): Point {
    // "Along the normal" is the flat-space move; a curved occupant would move
    // along a geodesic. Per-axis (the Wächter–Binder shape) so a wall on a
    // coordinate plane gets the absolute floor on its near-zero axis.
    const n = along.dir;
    return {
      x: offsetAxis(p.x, n.x, clearance),
      y: offsetAxis(p.y, n.y, clearance),
      z: offsetAxis(p.z, n.z, clearance),
    };
  },
};
