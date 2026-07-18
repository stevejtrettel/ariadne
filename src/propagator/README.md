# src/propagator — How Light Moves Between Events

The project's defining separation (docs/overview/01): a **material** says what
happens to light _at_ a vertex; a **propagator** says how light moves _between_
vertices. This module is the day-one mathematical abstraction that
docs/design/00 mandates — the general vocabulary, enforced while the only
occupant is Euclidean, so that nothing calcifies around straight-line
assumptions.

## The contract (what is fixed now)

- **`connect(a, b) → Connection[]`** — point-to-point connection is set-valued
  and permitted to fail. Euclidean space returns exactly one connection; S³
  (the sketched second occupant, milestone 2) returns antipodal multiples;
  general propagators may return none. Callers handle `[]` and iterate — the
  multiplicity is in the type today, which is most of what milestone 2 needs.
- **Each `Connection` carries its measure-conversion Jacobian** —
  `areaToSolidAngle(cosθ)`, the factor converting an area density at the
  target into a solid-angle density at the source. Euclidean: distance²/cosθ.
  In general it carries geodesic spread, which is why it is the propagator's
  to supply (docs/overview/03), never inline arithmetic in an estimator.
- **`offsetOrigin(position, normal)`** — the self-intersection escape. Owned
  here because "offset along the normal" is itself a straight-space idiom;
  a curved propagator offsets along the geodesic's initial data. The
  Euclidean occupant implements the Wächter–Binder scale-invariant offset
  (design/08): ±256 integer ulps per component along the normal, absolute
  fallback near coordinate planes. **f32-specified** (design/06 precision
  policy) — both twins compute the identical f32 quantity, measured
  bit-exact across the bridge (experiment 008), so spawn origins are shared
  exactly and cannot themselves fork a path.

## What is deliberately not in the contract yet

- **Segment tracing against scene geometry.** The propagator/traversal
  division of labor is decision-space question 5, genuinely open; tracing
  joins this interface when a non-straight-line propagator forces the
  question. Until then, `src/geometry`'s intersection is Euclidean-implicit
  traversal, and visibility testing (`occluded` in the reference integrator)
  waits with it.
- **Metric inner products.** Euclidean-implicit in `src/geometry/vec`.
- **Wavelength transformation** (gravitational redshift): specified in
  design/04's recomputation contract — the propagator transforms sensor-frame
  wavelengths to local ones; the Euclidean occupant is the identity map. It
  joins the code contract when a wavelength-shifting occupant exists.

The code contract is finalized against the second occupant, per design/00:
what milestone 2 is allowed to change is error reporting, GPU representation,
and division of labor — not the concept.
