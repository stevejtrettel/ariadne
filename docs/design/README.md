# design/

Planning documents for Ariadne. Where `docs/overview/` records the worldview (invariants,
terrain, vocabulary), this folder records the **decisions**: the plan shape, and one
document per settled or in-progress design question.

Reading order: start with `00-plan-shape.md`, which fixes the governing discipline and
the milestone sequence. Numbered documents after it each take one decision, argue it, and
record what was chosen and why. A decision doc is written _before_ the code that
implements it, and the code conforms to the doc.

Contents:

- `00-plan-shape.md` — the governing discipline (abstract the mathematics eagerly,
  commit to machinery lazily; prior art consulted per decision) and the milestone
  sequence (sampling system → platform probes → vertical slice → propagator forcing
  experiment).
- `01-sample-coordinates.md` — the randomness system: how stochastic decisions are
  addressed in primary sample space, the generator, and the API contract. The first
  decision and first build target (Milestone S).
- `02-platform-probes.md` — Milestone 0: the measurement probes (dispatch overhead,
  bandwidth curve, queue idiom, megakernel-vs-split) that turn the platform's costs
  into numbers, plus the WGSL sampling mirror's verification harness.
- `03-wavefront-decomposition.md` — milestone 1's stage/queue architecture: the
  megakernel-as-instrument framing, the R-ladder of candidate decompositions
  (settled by experiment 001), records-in-queues scoped by state lifetime, and the
  seam ladder of future splits with named triggers.
- `04-spectral-transport.md` — hero-wavelength transport: C = 4 with rotation
  placement, the pluggable distribution seam (uniform first), zero spectral bytes
  in the hot record, dispersion-collapse semantics, and the film conversion seam.
- `05-hot-record.md` — the 64 B path record: field-by-field residency arguments,
  scalar previous-pdf state (exact under the collapse commitment, with priced
  upgrade paths for media/fluorescence), the shared ray/hit record shape, and the
  reconstruction list. Layout deferred to experiment 002.
- `07-path-microscope.md` — the single-path replay instrument and the fork
  protocol (implemented 2026-07-17; both named targets dissected in
  experiment 007 — one shared mechanism, the ORIGIN_EPSILON comparand).
  Completed milestone 1's replay checklist item.
- `08-robust-offsets.md` — retiring ORIGIN_EPSILON (Accepted, implemented
  2026-07-17/18): stable reprojecting sphere intersection, barycentric quad
  hit points, R2 reconstruction-by-re-intersection, the scale-invariant
  f32-specified Wächter–Binder origin offset, t_min → 0, relative shadow
  margin. Accepted by experiment 008: both 007 anomalies closed, the
  same-seed bridge tightened ~150×.
- `09-light-tracer.md` — **Accepted** (2026-07-18, revised in planning
  review: the A_film estimator normalization, the transport-mode dormancy
  note): the light tracer as the second occupant of path construction,
  sequenced deliberately before the architecture document. The derived
  splat formula for our camera cross-checked against Mitsuba's
  perspective sensor, the endpoint-block axis reinterpretation, slot-grid
  path identity, the film-splat probe (P7) commission with its registered
  decision rule, and the named BDPT deferral.
- `06-cpu-gpu-twin.md` — the permanent CPU/GPU twinning: the role taxonomy of
  `src/` (domain modules / reference / engine / probes, defined by admission
  tests), the precision policy (f64 first attempt, f32-specified decision inputs), the
  three strengths of twin, and the verification tiers. Part 2 (path-level
  bridge semantics) deferred until GPU paths exist.
- `11-materials.md` — **Proposed** (2026-07-21, Stage-2, after the materials
  walkthrough): the generic `DecomposedMeasure` object (Lebesgue trichotomy —
  atoms / curves / AC — that `measure/` grows into, sampled by a two-level draw
  mapped onto the reserved `BsdfLobe`/`BsdfU`/`BsdfV` axes) and its first
  instance, chart-local materials; the scalar-measure / spectral-value layering
  (forced by the DAG, and the hero-wavelength split seen from the other side);
  diffuse / mirror / dielectric as trichotomy components with the Fresnel
  cancellation *derived*; the Veach-honest `TransportMode` naming with both η²
  formulas and the atypical-path witness; the two-flavor referee battery.
  Reduced radiance and curves named-but-deferred.
- `10-acceleration.md` — **Proposed** (2026-07-20, Stage-2, after a prior-art
  research pass): the BVH design. Primitives are boundable + intersectable
  (the procedural-primitive model — meshes / analytic / SDFs / instances all
  one abstraction); two-level (TLAS/BLAS) eventual, single-level now; the
  build/traversal split maps onto the two runtimes (binned-SAH recursive for
  `definition` now, wide/compressed/stackless reserved-and-measured for
  `optimized`); traversal on bounded chords (the curved-space seam, free in
  the interface); and the gate = `=== linearAggregate`. Sources cited.
