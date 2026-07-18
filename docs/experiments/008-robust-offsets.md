# 008 — Robust offsets: closing the epsilon comparand

**Date / device:** predictions registered 2026-07-17, before the
implementation ran on device; results appended after (device row in results).
**Code:** design/08 implemented — stable+reprojecting sphere intersection
(both twins), the Wächter–Binder f32-specified origin offset in the Euclidean
propagator occupant, t_min → 0 at every walk site, relative shadow margin.
**Feeds:** design/08 (acceptance); the geometry/propagator parity gates
(re-measured, tightened); the threshold-divergence census (the epsilon
comparand class should close); the default-scene hash baseline (re-baselined,
documented).

## Question

Does design/08's three-part fix close both of experiment 007's dissected
anomalies at their named comparands — and tighten, rather than disturb, every
gate that watches the twins?

## Prediction

Registered before running (planning-study numbers from the f32-emulated
harness are the basis; the device must confirm):

1. **Sphere parity tightens ~two orders**: the standard sphere case
   re-measures at ~1e-5-class relative (from 1.7e-3), grazing well under its
   gate; gates re-set at measured+margin.
2. **The glass firefly closes**: re-scan of (42,70), cornell-glass, 96²/32spp
   CPU-vs-R1 — the five phantom bounce-2 vertices (t ≈ 1–2.4e-3) become real
   ~140–154-unit chords on both sides; zero structural forks; max radiance
   delta at arithmetic scale.
3. **The R2 dark pixel closes**: re-scan of (41,66), cornell, 96²/8spp
   CPU-vs-R2 — sample 3's shadow ray agrees on visibility (the occluder
   margin moves from +7% of the old epsilon to decisively clear); the pixel's
   radiance delta collapses.
4. **Image tier**: cornell-glass 96²/32spp max-rel collapses from 29.0 to
   ≤ ~0.2 (the 005-era threshold-divergence band); cornell 96²/8spp vs R2
   dark-pixel fraction → 0.
5. **Nothing else moves**: the agreeing pixel (48,48) still produces
   fork-free transcripts within the 004/005 scales on all three engines; all
   CPU suites green.
6. **Hashes change and are re-baselined** — the offset relocates every spawn
   origin by ~4e-3 at scene scale, so per-path radiance shifts at arithmetic
   scale while images stay visually identical (per-pixel mean rel expected
   ~1e-3-class between old and new CPU baselines at 48²/4spp).

## Method

Implementation per design/08. Then, in order: full CPU suite; new 48²/4spp
CPU film hashes captured and diffed against the pre-change baseline
(magnitude reported); headless parity run for PAR-geometry / PAR-propagator
with observed maxima transcribed and gates tightened; the two 007 dissection
scans re-run verbatim; compare instrument on cornell-glass (R1) and cornell
(R2); microscope spot-check on the agreeing pixel for all three engines.

## Results

**Device row 1** — 2026-07-17/18, Apple silicon (`apple metal-3`),
HeadlessChrome 150.0.7871.125, macOS 26.5.

**Function tier** (parity, all 22 cases PASS, gates tightened where noted):

| case                              | before (004/006) | after       | gate (new) |
| --------------------------------- | ---------------- | ----------- | ---------- |
| intersect_sphere (standard)       | **1.681e-3**     | **2.79e-5** | 3e-4       |
| intersect_sphere (grazing)        | **0.017**        | **6.55e-4** | 5e-3       |
| intersect_quad (near-edge)        | 6.64e-5          | 6.12e-5     | 1e-4       |
| offset_origin (now f32-specified) | 1.14e-7 (rel)    | **0 ulp**   | ulp ≤ 2    |

The W-B offset measured **bit-exact across the bridge** (maxUlp 0.000 over
500 cases including fallback-path inputs) — the f32 specification held
outright.

**Two mid-run findings, both caught by the acceptance battery itself and
folded into design/08 as documented revisions:**

1. **Quad phantoms** (first dissection re-run): with t_min no longer
   masking sub-1e-3 hits, two samples re-forked — GPU re-hits of
   coordinate-plane quads at t ≈ 3.5e-6 and 2.6e-5. Möller–Trumbore's
   `origin + t·d` hit point carries ~t·ε _absolute_ error (~6.6e-5), which
   defeats the offset's near-zero fallback (1.5e-5) exactly on the quads
   whose plane sits on a coordinate axis. Fix: hit points from the
   barycentrics (u·e₁ + v·e₂ + v₀, base vertex last) — plane-axis
   components become exact and the fallback dominates by construction.
2. **R2's reconstruction seam was load-bearing, not optional** (image
   tier): cornell/R2 came back with meanY ratio 0.934 and **16% dark
   pixels** — shade-stage `origin + t·d` reconstruction re-created the same
   absolute-error profile at every NEE vertex, under-cleared by the
   fallback on the coordinate-plane quads. The single-pixel scan at (41,66)
   could not see it (its NEE vertices are on spheres); the image metrics
   did — the battery's redundancy earning its keep. Fix: reconstruction by
   **re-intersection of the known primitive** in shade_main (bitwise the
   intersect stage's hit, per determinism), honoring design/05's
   recoverability rule; `prim_normal` retired.

**Dissection tier** (after both fixes):

| target                            | before (007)               | after                    |
| --------------------------------- | -------------------------- | ------------------------ |
| glass firefly (42,70), r1, 32 spp | 5 forks, max radΔ ≈ 96     | **0 forks, radΔ 4.2e-6** |
| R2 dark pixel (41,66), r2, 8 spp  | visibility flip, radΔ 0.58 | **0 forks, radΔ 1.7e-6** |

**Image tier** (96², same-seed CPU-vs-GPU, compare instrument):

| scene / engine       | metric        | before        | after      |
| -------------------- | ------------- | ------------- | ---------- |
| cornell-glass / R1   | mean rel      | 4.37e-3       | **6.9e-7** |
| cornell-glass / R1   | max rel       | **29.0**      | **2.9e-4** |
| cornell / R2 (8 spp) | dark fraction | 1 flipped px  | **0**      |
| cornell / R0 (8 spp) | mean rel      | 1.06e-4 (005) | **7.3e-7** |
| ball / R1 (8 spp)    | mean rel      | —             | 2.7e-7     |

All three engines, both scenes: dark-pixel fraction 0, meanY ratios
1 ± 3e-8. The agreeing pixel (48,48) produces fork-free transcripts on
R0/R1/R2 with zero flagged fields, worst field rel 2.4e-6.

**Re-baseline** (documented event): default-scene hashes replaced
(48²/4spp f64-film SHA-256; old → new recorded in the session's scratch
and superseded in place). Drift old→new: mean per-pixel rel 9e-7 (ball) to
1.7e-4 (blocks), isolated maxima up to 0.31 on single pixels — individual
path re-randomization from relocated spawn origins at 4 spp, not bias
(meanY ratios above). All 79 CPU tests green throughout.

## Findings

All **real-workload tier**:

1. **Design/08 closes both experiment-007 anomalies at their named
   comparands** — zero structural forks over all 40 re-scanned samples,
   radiance deltas at 1e-6 — and the predictions (1)–(6) all held, two of
   them after mid-run revisions the battery itself forced.
2. **The same-seed bridge tightened ~150×**: mean per-pixel relative
   disagreement went from 1e-4-class (the 005-era baseline, then attributed
   to "f32 arithmetic") to **7e-7-class on every engine**. The naive sphere
   intersector had been the dominant term of CPU/GPU image disagreement all
   along — what looked like the noise floor was one bug.
3. **Absolute-error sources are the recurring villain**: every failure in
   this arc — sphere quadratic, quad `origin + t·d`, R2 reconstruction —
   put _ray-length-proportional absolute_ error against a _position-
   proportional_ (or constant) guard. The design rule that survives:
   positions must come from primitive-local arithmetic (reprojection,
   barycentrics, re-intersection), and guards must scale with what they
   guard.
4. **The f32-specified offset is bit-exact across the bridge** — spawn
   origins are now shared exactly, removing an entire divergence source the
   flat epsilon never controlled.
5. **Prediction audit:** the registered predictions were right in direction
   and magnitude, but the draft doc's two "not needed" claims (quads as-is,
   R2 reprojection optional) were both wrong — and both were caught within
   the hour by the acceptance instruments, which is the microscope + battery
   working exactly as designed. Silent versions of these two errors would
   have shipped as mysterious residual noise.

## Follow-ups

- The R-ladder timing rows are stale by one code generation (intersector
  cost changed on all variants symmetrically); re-run experiment 001's
  table when the next decomposition question opens, not before.
- The threshold-divergence census: the epsilon-comparand class is closed;
  remaining known classes (lobe u-vs-F, roulette u-vs-q, grazing hit/miss)
  are all _shared-input_ comparands now — max image rel 2.9e-4 at 32 spp
  puts an empirical ceiling on their current cost.
- The general quad limitation stands as named in design/08 (± spanning
  quads crossing a coordinate plane); trigger: any such geometry entering a
  scene.
