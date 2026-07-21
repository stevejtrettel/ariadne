// The propagator: how light moves *between* events, kept separate from what
// happens *at* events — the project's defining separation (overview/01, 03;
// doc 02 §4). This is the STAGE (doc 06 §2): the space both the light field
// and the camera inhabit. `Point` and `Tangent` are exported here and are
// *opaque* above this module — no arithmetic on them outside propagator/ and
// geometry/ (doc 02 §4, to be lint-enforced per §13), so no other code can
// even express the assumption that space is flat.
//
// Concrete-Euclidean for now, by design. Point/Tangent are backed by plain
// 3-vectors while Euclidean is the only occupant; the abstract, per-space
// form is finalized against the second occupant (S³/H³, milestone 2). The
// *concept* is fixed now; the representation finalizes then (doc 02 §4).
//
// `displace` (the self-intersection offset) is here, with `ErrorBound` — the
// clean fractional bound chosen in the Stage-2 walkthrough (2026-07-20).
// Geometry mints the bound on its hit; the propagator owns only the mechanics
// of moving off the surface in this space. The offset is f32-specified
// (doc 06), because it is decision-adjacent.

import { jacobian } from '../measure';
import type { Jacobian } from '../measure';

/**
 * A raw 3-component vector — the Euclidean ambient representation. Arithmetic
 * on it lives only in propagator/ and geometry/ (doc 02 §4).
 */
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A location in the space. Euclidean: a Vec3; opaque above the ambient layer. */
export type Point = Vec3;

/**
 * A direction BASED at a point. Based because an unbased direction determines
 * no geodesic under curvature — a free vector is a Euclidean accident we do
 * not rely on (doc 02 §4). `dir` is a unit vector. The based tangent *is* the
 * germ: the initial conditions that pick out a trajectory.
 */
export interface Tangent {
  readonly base: Point;
  readonly dir: Vec3;
}

/**
 * A finite directed piece of a trajectory: a based tangent (the germ) plus how
 * far along it runs. Named `Segment` — the project's word for the transport
 * between two adjacent vertices (overview/03). It replaces doc 02 §4's `Germ`:
 * the origin+direction half of that type *is* the based Tangent, and adding a
 * length makes it a definite piece, not a germ (walkthrough 2026-07-20).
 */
export interface Segment {
  readonly tangent: Tangent;
  readonly length: number;
}

/**
 * One way light travels from A to B. `connect` returns a *set* of these
 * because two points may be joined by zero, one, or many trajectories (S³'s
 * antipodal multiplicity is the sketched second occupant) — which forbids the
 * flat-space "there is always exactly one path" assumption from creeping in.
 */
export interface Connection {
  /** The finite path leaving A toward B (based at A). */
  readonly segment: Segment;
  /**
   * Direction of travel on ARRIVAL at B (based at B). Equal to the departure
   * direction in Euclidean; not so under curvature, where the path bends — the
   * material at B evaluates against this incoming direction.
   */
  readonly arrival: Tangent;
  /**
   * The geodesic-flow Jacobian determinant along the segment: the area a unit
   * of solid angle covers after the trip (Euclidean ℓ², S³ sin²ℓ, H³ sinh²ℓ).
   * A scalar — the *area* factor; the shape-distorting full matrix is deferred
   * to the manifold milestone. It carries both the 1/spreading falloff and the
   * area↔solid-angle conversion. Contract properties: symmetry
   * spreading(a→b) = spreading(b→a) (reciprocity requires it), and near-zero
   * reported honestly rather than clamped (a near-zero is a real caustic).
   */
  readonly spreading: number;
}

/**
 * A bound on how far a computed position may sit from the true surface, in the
 * two regimes floating point forces apart (Stage-2 walkthrough 2026-07-20): a
 * `relative` part that scales with the coordinate magnitude (float spacing is
 * ~|x|·ε — the far-from-origin regime), plus an `absolute` floor (the near-zero
 * regime, where a small coordinate still carries absolute arithmetic error).
 * The true surface lies within `relative·|p| + absolute` of the computed point.
 * Minted by geometry — each intersector's honest bound, carried on its hit
 * (`Hit.positionError`); consumed by `displace`. Scalar now; a per-axis form is
 * an additions-only extension when meshes need it.
 */
export interface ErrorBound {
  readonly relative: number;
  readonly absolute: number;
}

export interface Propagator {
  /**
   * All connecting trajectories from `a` to `b`: possibly empty (coincident or
   * unreachable), possibly plural (curvature). Deterministic and replay-stable;
   * callers must handle the empty case.
   */
  connect(a: Point, b: Point): readonly Connection[];
  /**
   * A spawn origin for a ray leaving `p` along the based normal `along`, nudged
   * off the surface far enough to clear `clearance` — the intersector's
   * position-error bound (geometry's, carried on the hit). The propagator owns
   * only the MECHANICS of the move in this space; "along the normal" is a
   * flat-space idiom — a curved occupant moves along a geodesic. The offset is
   * f32-specified (doc 06): both runtimes compute it in f32, or a
   * self-intersection yes/no could fork the twins.
   */
  displace(p: Point, along: Tangent, clearance: ErrorBound): Point;
}

/**
 * Mint the area→solid-angle conversion Jacobian for a connection:
 * pdf_ω = pdf_A · (spreading / cosθ). `spreading` is this propagator's
 * (Connection.spreading); `cosθ` is the surface's — the positive cosine
 * between the target's normal and the arriving segment, supplied by the
 * caller. The propagator owns the mint because it owns `spreading`
 * (doc 02 §3/§4).
 */
export function areaToSolidAngle(
  spreading: number,
  cosTheta: number,
): Jacobian<'area', 'solid-angle'> {
  return jacobian(spreading / cosTheta);
}
