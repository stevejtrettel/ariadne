# 007 — The path microscope: dissecting the two named divergences

**Date / device:** predictions registered 2026-07-17, before any dissection
was run; results appended after (device row in results).
**Code:** the path microscope (design/07): CPU `PathObserver` transcript
(`src/reference/transcript.ts`), the fork protocol
(`src/reference/compare-transcripts.ts`), the GPU trace dump
(`src/engine/trace-layout.ts`, `trace.wgsl`, write sites in all three
R-ladder kernels), and the twins-page instrument
(`?microscope=<px>,<py>,<sample|scan>`).
**Feeds:** design/06 part 2 (path-level bridge semantics — written from this
experiment's protocol); the threshold-divergence census; closes milestone 1's
"single-path replay" checklist item.

## Question

The twin pipeline has two anomalies on record with no mechanism: R2's dark
pixel — (41,66) at 96²/8spp/depth 8, cornell, bright on the CPU (Y ≈ 2.07)
and zero on R2 (experiment 001) — and the glass firefly — cornell-glass,
96²/32spp, CPU-vs-R1, one pixel at max-rel ≈ 29 where the GPU found a caustic
the CPU missed (experiment 006). What is the exact comparand that forks each
path, per the fork protocol?

## Prediction

Registered before the first dissection, from design/07 (which drafted them at
planning time):

1. **R2 dark pixel — forks at an _intersection_ comparand.** Per-module
   FMA/fast-math scheduling differences between R2's intersect stage and the
   R0/R1 arithmetic flip a silhouette-grazing hit. All 8 samples fork
   _consistently_ (the pixel's rays share near-marginal geometry) — the
   all-samples-dark signature of 001. Mechanism note from 001's results
   stands as the concrete guess: light seen via the mirror, maximally
   threshold-sensitive.
2. **Glass firefly — forks at a _lobe_ comparand.** At some glass bounce,
   u_lobe lands within ~1e-7 of F, with F_cpu and F_gpu straddling it; the
   GPU branch enters a delta chain that reaches the light (the caustic path)
   while the CPU branch does not. A single sample carries the firefly; the
   other 31 agree structurally.
3. If either prediction is wrong, that is the more valuable outcome (the
   standing audit rule), and the actual comparand values get recorded either
   way.

## Method

- **Instrument gate first (no dissection before the microscope reads
  true):** on an agreeing cornell pixel — (48,48), sample 0, 96² — CPU-vs-R0,
  CPU-vs-R1, and CPU-vs-R2 transcripts must produce _no fork_ and pre-fork
  field diffs within the measured scales of experiments 004/005.
- R2 dark pixel: `?microscope=41,66,scan&scene=cornell&engine=r2&size=96&spp=8`.
- Glass firefly: locate the max-rel pixel via the compare instrument
  (`?compare=96,32&scene=cornell-glass`, argmax added to its metrics), then
  `?microscope=<px>,<py>,scan&scene=cornell-glass&engine=r1&size=96&spp=32`.
- All runs headless per the probes README recipe; transcript JSON between
  `MICROSCOPE_JSON_BEGIN/END` sentinels.

## Results

**Device row 1** — 2026-07-17, Apple silicon (`apple metal-3`), HeadlessChrome
150.0.7871.125, macOS 26.5.

**Instrument gate** (agreeing pixel (48,48), cornell 96², sample 0): CPU vs
each of R0, R1, R2 — no fork, matching terminals (roulette/roulette), zero
flagged fields; worst pre-fork diffs `hit.t` 6.9e-6, `nee.contribution`
2.9e-6, `throughputAfter` 8.8e-7 — inside the 004/005 scales. A scan of 8
samples on R1: all agree. The compare instrument re-run on `cornell-glass`
96²/32spp reproduced experiment 006's metrics to the last digit (mean rel
4.367e-3, max rel 29.006, meanY ratio 0.99949) — the trace plumbing changed
nothing in the images. The microscope reads true.

**Dissection 1 — R2 dark pixel (41,66), cornell, 8 spp.** No structural fork
in any sample. Seven of eight samples agree _exactly_ (radiance 0 both
sides). Sample 3 — camera → mirror sphere (prim 7) → diffuse sphere (prim 6)
— carries all the pixel's light in one NEE contribution at bounce 1
(Σ lanes ≈ 0.58), and there the protocol reports a visibility note: CPU
shadow ray reaches the light, R2's is blocked. The R1 transcript of the same
path identity sides with the CPU (unoccluded). f64 replay of the shadow test
from each side's recorded vertex names the occluder: **the diffuse sphere
itself, at t = 1.071e-3 — 7% above ORIGIN_EPSILON = 1e-3** (every other
primitive clears by 5.4e-2). The R2-vs-R1 seam: R2's shade stage
_reconstructs_ the vertex as `origin + t·direction` while R1 uses the
intersector's arithmetic; the reconstructed vertex differs by ~1.1e-4, and
that nudge decides the self-occlusion. Comparand: the shadow ray's
self-intersection t against ORIGIN_EPSILON.

**Dissection 2 — glass firefly (42,70), cornell-glass, 32 spp, CPU vs R1.**
Five samples fork (7, 8, 9, 20, 23), all with one signature: camera → mirror
→ glass entry (transmit) → then **the GPU's bounce-2 vertex is a phantom** —
t ∈ {1.04, 1.68, 1.94, 2.11, 2.36}e-3, just above ORIGIN_EPSILON — where the
CPU traverses the real 140–154-unit chord. f64 measurement of each side's
bounce-1 vertex against the true sphere: CPU on the surface to ~1e-12; **GPU
1.9–3.2e-3 outside it** (f32 hit-position error at camera distance ~1068).
The 1e-3 inward spawn offset under-compensates, so the refracted ray
re-enters the surface-as-represented; the phantom vertex draws a fresh
Fresnel lobe with bounce-2 axes and the geometry diverges completely while
staying _structurally_ aligned (both sides keep hitting prim 6) until the
first structural fork at bounce 3 (floor vs sphere; the protocol's pre-fork
diffs flag bounce-2 `hit.t` at rel 1.0 — origin of divergence visible before
the fork line). Sample 23's phantom branch ricochets inside the glass and
exits into the light: radiance ≈ 96 vs CPU ≈ 0.2 — the firefly, exactly
1/32-weighted into max-rel ≈ 29. Comparand: the spawn ray's
self-intersection t against ORIGIN_EPSILON.

## Findings

All **real-workload tier**:

1. **Both anomalies are one mechanism: ORIGIN_EPSILON = 1e-3 is commensurate
   with f32 hit-position error at the Cornell scene scale (~2–3e-3 at
   camera-ray distances).** The R2 dark pixel is its shadow-ray face
   (spurious self-occlusion), the glass firefly its spawn-ray face (phantom
   re-entry vertex). This is precisely the risk pre-registered in
   `euclidean.ts` ("may need scaling by distance when the engine meets real
   scenes") and quantified by experiment 004's 1.7e-3 sphere-intersection
   bound — the microscope connects that function-tier number to both
   image-tier anomalies mechanically.
2. **Both pre-registered predictions were wrong** (the audit rule's more
   valuable outcome). Not an intersection-FMA fork: R2's dark pixel has _no
   structural fork at all_ — and not all samples, but exactly one, carrying
   the whole pixel in one shadow ray. Not a lobe-straddle fork: the firefly's
   u_lobe was nowhere near F; the lobe _decision_ was innocent. The
   threshold-divergence census gains a class that was not on its list: the
   **epsilon comparand** (self-intersection t vs ORIGIN_EPSILON), now its
   dominant member.
3. **The fork protocol's two-layer output earned its shape**: structural
   comparison correctly kept walking through a bounce where the two sides
   were geometrically ~120 units apart yet structurally identical (same
   primitive, same lobe), while the flagged pre-fork field diffs (`hit.t`
   rel 1.0 at bounce 2) pointed at the true origin. Fork line = where
   divergence manifests; flagged diffs = where it begins. Recorded into
   design/06 part 2 as protocol semantics.
4. **R2's reconstruction seam is real but secondary**: rebuilding the vertex
   from (t, prim) in the shade stage lands ~1e-4 from the intersector's own
   f32 value — harmless except exactly at an epsilon-marginal comparand,
   where it decides the outcome (the dark pixel). The primary failure scale
   (2–3e-3) is shared by all GPU variants.

## Follow-ups

- **The epsilon decision is now forced**: a distance-scaled (or
  normal-projected) spawn/shadow offset — pbrt's rounding-error-bounded
  offset is the prior art — replaces the flat 1e-3. Reopen
  design/05's ORIGIN_EPSILON note; re-run both dissections and experiment
  006's image metrics as the acceptance test (the firefly and the dark pixel
  should both close).
- The trace could record the occluding primitive id in the NEE record
  (currently recovered by f64 replay — cheap but manual).
- The microscope's scan mode is the right acceptance instrument for any
  future epsilon/offset change: it turns "images differ less" into "the
  named comparands moved off the threshold."
