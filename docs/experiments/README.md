# experiments/

The lab notebook: one numbered file per experiment, kept forever. Where `docs/design/`
records decisions and `docs/references/` records sources, this folder records **what we
measured, what we predicted, and what actually happened** — including the failures
and the wrong predictions, which are often the most valuable entries.

An experiment file follows this template:

```markdown
# NNN — Title

**Date / device:** (adapter, browser, OS — a number without its device is noise)
**Code:** (the probe or harness that ran it, at what commit once history exists)
**Feeds:** (which design doc or decision consumes the result)

## Question

One sentence. If it can't be one sentence, it's several experiments.

## Prediction

Written BEFORE running. What we expect and why. The prediction audit — comparing
this section to the results — is half the point; an experiment whose outcome
surprised us teaches more than one that confirmed us.

## Method

Enough detail that the experiment could be re-run and the numbers re-derived,
including the correctness oracle guarding it.

## Results

The numbers, device-stamped. Tables preferred.

## Findings

What we now believe, each finding labeled with its **evidence tier**:

- _synthetic_ — measured on a toy workload; sets defaults and ranks hypotheses,
  never permanently rejects a technique;
- _real-workload_ — measured on the actual renderer; settles the question until
  conditions change (hardware, workload, scale).

## Follow-ups

What this experiment says should be measured next, and what should be re-measured
when conditions change.
```

Rules, inherited from `docs/design/00-plan-shape.md`:

- every experiment has a CPU oracle or equivalent correctness guard — timing
  numbers from unverified GPU work are worse than no numbers (they look true);
- output buffers are poisoned before correctness runs (experiment 000's hard
  lesson: a broken variant "passed" on a previous variant's stale results);
- GPU error surfacing stays on for every run;
- conclusions cite shapes and ratios, not absolute milliseconds;
- synthetic results never say "rejected" — only "default-deferred," with the
  condition that would reopen them named.

Contents:

- `000-milestone-0-probes.md` — the founding entries (P1–P5c), recorded before
  this convention existed; summary and pointers into design/02.
- `001-decomposition-real-slice.md` — megakernel vs R1 vs R2 on the real
  workload: **the crossover exists** — the fused wavefront beats the megakernel
  (R1/R0 = 0.73–0.92); prediction wrong, evidence-tier rule vindicated; R1
  adopted as milestone 1's decomposition.
- `002-queue-record-layout.md` — AoS vs hybrid on the real slice: hybrid ties
  or loses (prediction wrong again); AoS adopted; the rule sharpens to
  field-access _selectivity_; hybrid also violates the 8-buffer floor.
- `003-spectral-twin-parity.md` — the first twin-parity run: the wavelength map
  measured at ≤1–2 ulp (not bit-exact — prediction wrong, fallback posture
  absorbed it), tolerance twins far inside their gates.
- `004-phase2-twin-parity.md` — geometry/propagator/materials/endpoints twins:
  all pass; sphere intersection at scene scale measured at 1.7e-3 (the
  shadow-acne mechanism quantified — feeds R0's epsilon decision), and
  near-coincident connect at 3.2% (the origin-rebasing datum).
- `006-dielectric.md` — glass through the twin pipeline: parity clean
  (near-critical Fresnel 3 orders better than feared), images agree, the lobe
  decision becomes the dominant threshold-divergence class (one bright
  firefly fork — the microscope's second target).
- `005-r0-first-light.md` — the R0 megakernel vs its CPU twin, same seed:
  per-pixel agreement at f32-arithmetic scale (1e-4 / 3.7e-7), isolated
  threshold divergence bounded at 0.17, zero acne (the 004 bound correctly
  predicted the system-level outcome). First GPU light.
- `007-path-microscope.md` — the microscope's first dissections: both named
  anomalies (R2 dark pixel, glass firefly) reduce to **one mechanism** —
  ORIGIN_EPSILON commensurate with f32 hit-position error at scene scale
  (spurious self-occlusion / phantom re-entry). Both predictions wrong; the
  epsilon decision is now forced; the census gains the epsilon comparand as
  its dominant class.
- `008-robust-offsets.md` — design/08's acceptance: both 007 anomalies
  **closed at their comparands** (0 forks, radΔ ~1e-6), sphere parity
  tightened 60× (1.7e-3 → 2.8e-5), the same-seed bridge tightened ~150×
  (image mean rel 1e-4 → 7e-7 — the naive intersector _was_ the "noise
  floor"), the f32-specified offset bit-exact. Two draft claims ("quads
  as-is", "R2 reprojection optional") proven wrong mid-run by the battery
  and revised on purpose; hashes re-baselined (documented event).
- `009-light-tracer.md` — design/09's acceptance, all four parts: the
  cornell-blocks equality gate met (LT/PT meanY ratio 1.0008 — the A_film
  normalization validated empirically); P7 measured on a replayed real
  splat stream (**fixed-point u32 chosen** — fastest at realistic
  contention and bit-reproducible; CAS cliffs 126×-to-unusable; plain
  stores lose 20–50% of the light); the twin gate met with an audited
  scale miss (bridges 2e-7/2.4e-5/1.8e-4, every residual attributed — the
  new pixel-bin fork class; **GPU film bit-reproducible across runs**);
  complementarity demonstrated (crisp caustics at 24 waves vs PT's
  firefly field; spheres black in LT as registered). Part E builds the
  light microscope (design/07's amendment) and observes the bin fork it
  predicted: CPU f64 film_x 77.99999845942266 floors to 77, its f32 rounding
  78.0 floors to 78 (ulpGap 0 — the disagreement is in the floor, not the
  value). Second-occupant moment reached: accretion audit next, then the
  architecture doc.
