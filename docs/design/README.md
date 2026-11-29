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
  Completed milestone 1's replay checklist item. Amended 2026-07-18 for its
  second occupant: light paths and the shared path-record vocabulary
  (subpath + kind-tagged connections), under which the light microscope was
  built (experiment 009 part E).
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
  tests), the precision policy (f64 oracle, f32-specified decision inputs), the
  three strengths of twin, and the verification tiers. Part 2 (path-level
  bridge semantics — the fork protocol) written 2026-07-17 from the
  implemented protocol, after experiment 007's dissections.
- `10-measures-and-mis.md` — **Partially implemented** (2026-10-03):
  the scattering/sampling contract separates continuous coefficients from
  atomic masses and sampling probabilities. Existing materials use this
  contract on CPU and GPU; composition checks include a test-only mixture.
  Final-bounce NEE weighting is corrected. General mixture composition,
  measure brands, and configurable MIS remain proposals. The segment-rule
  and offset-storage proposals are withdrawn.
- `11-single-interface-transport.md` — **Implemented for existing materials** (2026-10-03): derives camera radiance and light-packet power
  weights from Snell's law and power conservation. Single-interface CPU
  tests verify the corrected light-tracer transmission factor without
  enter/exit cancellation, with GPU material and path comparisons. Specifies the transport convention and atomic
  masses required by design/10, and states the limited role of adjoint duality.
