# design/

Planning documents for Ariadne. Where `overview_docs/` records the worldview (invariants,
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
