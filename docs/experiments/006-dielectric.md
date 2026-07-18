# 006 — The dielectric: glass through the whole twin pipeline

**Date / device:** prediction registered 2026-07-17 before the runs; results
appended same day (device row in results).
**Code:** `Dielectric` in `src/materials` (+ the `Material.sample` lobe
argument — the interface's third-occupant evolution), WGSL twins
`fresnel_dielectric`/`refract_direction`, dielectric branches in R0 and the
wavefront shade core, `cornell-glass` scene config. Prior art:
`docs/references/materials.md`.
**Feeds:** the materials interface contract; design/05's etaScale deferral;
the threshold-divergence census (a new divergence class: the lobe decision).

## Question

Does the smooth dielectric — the first two-lobe material and the first
consumer of the `BsdfLobe` axis — pass the twin pipeline (function parity,
same-seed image agreement) without disturbing anything that existed, and what
does its lobe decision add to the threshold-divergence census?

## Prediction

Written before running.

1. **Nothing that existed moves**: default scenes remain bit-identical on the
   CPU (the lobe axis is consumed but unused by single-lobe materials — pure
   function, no state), and the existing parity/correctness suites stay
   green. [Verified pre-registration: the CPU bit-identity gate already
   passed during implementation.]
2. **Function parity**: `fresnel_dielectric` and `refract_direction` pass at
   1e-5 on standard grids; the near-critical Fresnel band (where dF/dθ
   diverges) measures amplified error — between 1e-4 and 1e-2 — under its
   loose gate, with TIR-side values agreeing exactly (both sides compute the
   constant 1).
3. **Image agreement, glass scene**: mean per-pixel relative difference
   stays arithmetic-scale but _worse than the mirror scene_ (more delta
   chain depth, plus a new divergence class: the lobe decision u < F, where
   F differs by f32 across the bridge) — mean in 1e-4..1e-3, **flipped
   pixels elevated but bounded: more than the mirror scene's ~1, fewer
   than ~30** at 96²/32spp, concentrated on the glass sphere's silhouette
   and internal-reflection features.
4. **Expected physics, stated so nobody mistakes it for a bug**: the glass
   sphere's shadow is dark (NEE treats glass as an occluder — no caustic
   from light sampling) and the caustic under the sphere emerges only
   slowly via delta chains hitting the light. Both are unbiased behavior of
   the slice's estimator; caustic efficiency is future work (that is what
   the envelope's bidirectional/manifold methods are _for_).

## Method

Function tier: new parity cases in the materials suite (standard grids both
interface sides, near-critical adversarial band, refraction with TIR band
excluded). Image tier: the twins compare instrument, `cornell-glass`, 96²,
32 spp, CPU vs R1 (the adopted default), metrics + images inspected.
Default-scene bit-identity gated by hash against the phase-0 baseline.

## Results

**Device row 1** — 2026-07-17, Apple silicon (`apple metal-3`), HeadlessChrome
150.0.0.0, macOS.

Function parity (materials suite, all PASS):

| case                                 | cases | gate | observed max |
| ------------------------------------ | ----- | ---- | ------------ |
| fresnel_dielectric (both sides, 3 η) | 900   | 1e-5 | 3.49e-7      |
| fresnel_dielectric (near-critical)   | 6     | 1e-2 | **5.33e-6**  |
| refract_direction (both sides)       | 240   | 1e-5 | 1.16e-7      |

Image agreement (`cornell-glass`, 96², 32 spp, CPU vs **R1** — the adopted
default): meanY ratio 0.99949; mean per-pixel rel **4.37e-3**; max per-pixel
rel **29.0** (one pixel); dark-pixel fraction 2.4e-4 (~1 pixel). Visual
inspection: images indistinguishable — refraction of the walls through the
sphere, Fresnel-bright silhouette, dark glass shadow, mirror untouched.
Default scenes bit-identical to the phase-0 baseline (hash-gated) and all 61
CPU tests green.

## Findings

All **real-workload tier**:

1. **The dielectric passes the twin pipeline end to end** — third material,
   first two-lobe sampling, first `BsdfLobe` consumer — with zero disturbance
   to anything pre-existing (bit-identity held through an interface change,
   which is what pure-function sampling buys).
2. **Near-critical Fresnel measured 5.3e-6 — three orders better than
   predicted.** The dF/dθ divergence does not amplify f32 error at 1e-4
   offsets the way the prediction feared; the pessimism was misplaced
   (prediction audit: wrong, in the good direction).
3. **The lobe decision is now the census's dominant divergence class, and it
   diverges bright as well as dark**: the mean per-pixel figure (4.4e-3,
   above the predicted band) decomposes into one firefly pixel (rel 29 — a
   GPU path forking _into_ a glass→light caustic chain the CPU path missed,
   contributing ~3.1e-3 of the mean alone) plus a ~1.2e-3 remainder at the
   predicted band's edge. Threshold divergence at 1/spp weight now has both
   signs on record; the microscope has a second named target.
4. **The expected physics is present and is not a bug**: dark glass shadow
   (NEE sees glass as occluder), caustics only via delta chains — unbiased,
   slow, and the standing motivation for the envelope's bidirectional
   methods.

## Follow-ups

- Microscope targets now: R2's dark pixel (001) and the glass firefly fork
  (006) — design/06 part 2 has its case list.
- Optional R-ladder row on `cornell-glass` when the decomposition question
  next reopens (a third, costlier material nudges toward R2's regime).
- etaScale stays deferred (design/05 note); reopen on roulette-variance
  evidence in glass-heavy scenes.
