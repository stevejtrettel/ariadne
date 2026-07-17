// The propagator: how light moves *between* events, kept separate from what
// happens *at* events — the project's defining separation (docs/overview/01,
// 03). This interface is the day-one mathematical abstraction that
// docs/design/00 mandates: every segment operation the transport code needs
// passes through it, in the general vocabulary, even while the only occupant
// is Euclidean. The code contract is finalized against the second occupant
// (S³/H³, milestone 2); the *concept* is fixed now.
//
// Not yet part of the contract, on purpose: segment tracing against scene
// geometry (the propagator/traversal division of labor is decision-space
// question 5 — tracing joins this interface when a non-straight-line
// propagator forces the question) and metric inner products (Euclidean-
// implicit in src/geometry/vec until then).

import type { Vec3 } from '../geometry/vec';

/**
 * One connecting segment between two points. There may be none, one, or many
 * (S³'s antipodal multiplicity is the sketched second occupant) — which is
 * why `connect` returns a set.
 */
export interface Connection {
  /** Unit direction of departure at the source point. */
  readonly direction: Vec3;
  /** Unit direction of travel on arrival at the target (Euclidean: equal to
   * `direction`; not so under curvature). */
  readonly arrivalDirection: Vec3;
  /** Segment length (parameter length of the connecting segment). */
  readonly distance: number;
  /**
   * The measure-conversion Jacobian |dω/dA⊥|: converts a density per unit
   * area at the target into a density per unit solid angle at the source,
   * pdf_ω = pdf_A · areaToSolidAngle(cosθ), where cosθ is the (positive)
   * cosine between the target's normal and the arriving segment. The
   * propagator supplies this because in general it carries geodesic spread,
   * not just distance²/cosθ (docs/overview/03: "the conversions between
   * measures … carry geometric Jacobian factors that the propagator
   * supplies").
   */
  areaToSolidAngle(cosTheta: number): number;
}

export interface Propagator {
  /** All connecting segments from `a` to `b`: possibly empty, possibly
   * plural. Connection is permitted to fail; callers must handle []. */
  connect(a: Vec3, b: Vec3): readonly Connection[];
  /** A spawn origin for a segment leaving `position` on the side of unit
   * `normal` — the self-intersection escape, owned by the propagator because
   * "just offset along the normal" is itself a straight-space idiom. */
  offsetOrigin(position: Vec3, normal: Vec3): Vec3;
}
