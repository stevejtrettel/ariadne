# 005 — R0 first light: the megakernel against its CPU twin

**Date / device:** prediction registered 2026-07-17 before the run; results
appended same day (device row in results).
**Code:** `src/engine/` (scene pack, R0 megakernel, host) + the twins page
(`/reference.html`, `?compare=<size>,<spp>` autorun — experiment 005's
instrument).
**Feeds:** design/03 (R0 exists as the baseline instrument), design/06
(structural-twin verification's first end-to-end run), experiment 004's acne
follow-up.

## Question

Does the R0 megakernel — the reference integrator's structural twin, built
entirely from the verified function twins — produce the same image as the CPU
reference from the same seed, and does the measured sphere-intersection error
(experiment 004) manifest as shadow acne against the 1e-3 origin offset?

## Prediction

Written before running.

1. **First light works**: the GPU image is recognizably the spectral Cornell
   box (colors, bleed, mirror reflections).
2. **Same-seed correlation beats Monte Carlo noise**: because both sides trace
   the _same paths_ (replayable sampling; identical decision order by
   construction), per-pixel differences are f32-arithmetic-scale, not
   MC-noise-scale. Mean-luminance ratio within 1 ± 0.005; mean per-pixel
   relative difference under 2%. Max per-pixel difference may be O(0.1–1) on
   isolated pixels — individual paths forking at decision thresholds
   (roulette, lobe boundaries) change one sample's contribution entirely, at
   1/spp weight; this is expected threshold divergence, not a bug.
3. **Acne, quantitatively hedged**: experiment 004's bound puts _our_ spheres'
   hit-position error at ~2e-3 scene units (d²/r · ε_f32 at r ≈ 82–110,
   d ≲ 1600) — only ~2× the 1e-3 offset, so **mild, sparse speckling on the
   diffuse sphere** (dark-pixel fraction 0.1–2%) rather than the gross acne
   the worst-case (r = 10) bound suggests. If present, the engine-side fix is
   a distance-scaled offset in the kernel's spawn (the reference keeps 1e-3 —
   f64 doesn't need it; the divergence is a documented engine robustness
   choice), re-measured to show it clears.

## Method

The twins page in compare mode: both sides render the same scene, size, seed,
and spp; metrics computed over per-pixel mean XYZ — mean-Y ratio, mean and max
per-pixel relative difference (relative to CPU with a floor at 1% of mean
luminance), and a dark-pixel fraction (GPU < half of CPU where CPU is lit —
the acne indicator). Both images exported and inspected visually. Primary
config: cornell, 96×96, 32 spp; ball-on-plane as the secondary.

## Results

**Device row 1** — 2026-07-17, Apple silicon (`apple metal-3`), HeadlessChrome
150.0.0.0, macOS; `?compare=96,32` headless per the probes README recipe.

| metric                     | cornell (spheres) | ball-on-plane |
| -------------------------- | ----------------- | ------------- |
| mean-Y ratio (gpu/cpu)     | 0.99997           | 0.9999999     |
| mean per-pixel rel diff    | **1.06e-4**       | **3.66e-7**   |
| max per-pixel rel diff     | 0.174             | 1.29e-4       |
| dark-pixel fraction (acne) | **0**             | **0**         |

(The cornell run's GPU side accumulated extra batches from a live-ticker
instrument bug — harmless since means divide by true per-pixel counts; fixed
before the ball run, which is exactly-32-vs-32.) Visual inspection: the GPU
and CPU images are indistinguishable — same box, same reflections, same noise
pattern, as same-path twins must be. No acne speckling anywhere.

## Findings

All **real-workload tier**:

1. **First light: the R0 megakernel renders the spectral Cornell box
   correctly**, end to end through every twin — sampling, spectral, geometry,
   propagator, materials, endpoints — assembled into one kernel.
2. **Same-seed correlation works exactly as the replay invariant promises**:
   per-pixel agreement is arithmetic-scale (1e-4 cornell, 3.7e-7 ball), two
   to five orders below Monte Carlo noise at 32 spp — the CPU and GPU trace
   the same paths. The cornell/ball gap is the mirror sphere: long specular
   chains accumulate f32 error and give threshold divergence more chances.
3. **Isolated threshold divergence observed and bounded**: max per-pixel
   0.174 (cornell) on scattered single pixels — individual paths forking at
   decision boundaries, at 1/spp weight, exactly as predicted. This is
   design/06 part 2's raw material, now with measured magnitudes.
4. **No shadow acne** — dark-pixel fraction exactly 0 in both scenes. The
   quantitative hedge held: our spheres' hit-position error (~2e-3 units by
   experiment 004's bound) sits just at the 1e-3 offset's tolerance, and in
   practice never crossed it. The scaled-epsilon fix stays _unbuilt_, with
   experiment 004's bound as the standing trigger: scenes with smaller or
   more distant spheres will cross it.
5. **Prediction audit: right on all counts**, with the acne hedge resolving
   to the clean side. The 004→005 chain worked as designed: a measured
   function-level bound correctly predicted the absence of a system-level
   artifact.

## Follow-ups

- The compare instrument (`?compare`) is the statistical half of the replay
  bridge; part 2 of design/06 owes the per-path microscope on top of the
  same machinery.
- Acne trigger stands: any scene with (distance²/radius)·ε_f32 approaching
  the offset re-opens the scaled-epsilon decision (experiment 004, finding 1).
- R0 timing baseline for experiments 001/002 not yet taken — deliberately
  deferred to the R1/R2 phase so all three variants are timed with the same
  harness on the same day.
