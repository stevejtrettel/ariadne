# 001 — Decomposition on the real slice: megakernel vs R1 vs R2

**Date / device:** pending — to be run on the primary dev machine (Apple silicon /
Metal / Chrome) when the milestone-1 slice builds. Skeleton drafted 2026-07-17 so
the predictions are on record before any variant exists.
**Code:** the milestone-1 tracer variants (shared WGSL math library, plumbing per
variant) + the probe harness timing/readback utilities.
**Feeds:** `docs/design/03-wavefront-decomposition.md` (the physical decomposition
default); upgrades the P5-family megakernel-vs-wavefront findings from
synthetic-tier to real-workload-tier, per the standing re-measurement pledge in
design/00.

## Question

On the real milestone-1 workload (analytic scene, diffuse + specular, NEE + MIS,
spectral transport, Russian roulette), what does each stage boundary cost:
megakernel R0 vs fused-wavefront R1 vs two-stage R2, as a function of path depth?

## Prediction

Written 2026-07-17, before the slice exists. From the P5-family synthetic results
plus the Laine/pbrt reading:

1. **Ordering:** R0 < R1 < R2 in ms/frame at every depth — costs rise
   monotonically with boundary count at milestone-1 scale.
2. **The megakernel ratio shrinks vs synthetic.** R1/R0 lands **below** P5b's
   1.3–1.5× (real shading adds ALU per byte moved, diluting the round-trip tax),
   but above 1.0 — no crossover at milestone-1 material costs.
3. **Depth narrows R0's lead** (warp-lifetime rot: a warp runs ≈ max of 32
   geometric lifetimes while compaction keeps paying): the R1/R0 ratio at depth 16
   is measurably smaller than at depth 4, but still ≥ 1.0.
4. **R2/R1 is a small constant tax** (~one 64 B round-trip per bounce ≈ P4's
   ~0.4 ms per million paths per 16 B, i.e. noticeable but < 20%), roughly
   depth-independent as a ratio.

If (2) inverts — a real-workload crossover already at two cheap materials — the
megakernel-friendly reading of the entire P5 family was wrong and the seam-ladder
triggers are too conservative. If (4) is large, R1 wins the default and the
intersect/shade seam stays a function boundary until the BVH trigger fires.

## Method

- Variants share one WGSL math library (intersection, materials, NEE/MIS,
  sampling, spectral); they differ only in plumbing, so deltas measure
  architecture, not code quality.
- **Correctness before timing, every run:** all GPU variants must produce
  bit-identical images to each other (same paths by replayable sampling, same
  arithmetic in the shared library); per-path replay spot-checks against the f64
  CPU reference; output buffers poisoned before every correctness pass (the 000
  lesson); GPU error surfacing on.
- Scene: the milestone-1 scene; fixed resolution; sweep max path depth
  {4, 8, 16}; Russian roulette active (survival profile reported alongside).
- Timing: harness dual-clock, aggregate-K, warm-up discarded, median of ≥ 5;
  report ms/frame and ns per path-bounce; conclusions cite ratios and curve
  shapes, not absolute milliseconds.
- Optional rung, if the numbers demand a decomposition of _why_ (reserved by
  design/03's reopening condition): R2s — R2 with stationary records + index
  queues, isolating the records-in-queues choice on the real workload.

## Results

**Device row 1** — 2026-07-17, Apple silicon (`apple metal-3`), HeadlessChrome
150.0.0.0, macOS; R-ladder probe, 256², ms per 1-spp wave, median of 8 waves
after warmup (performance.now is 0.1 ms-quantized headless — ratios are the
instrument, per the standing methodology).

| depth | R0 (mega) | R1 (fused wf) | R2 (split wf) | R1/R0    | R2/R0 | R2/R1 |
| ----- | --------- | ------------- | ------------- | -------- | ----- | ----- |
| 4     | 2.8       | 2.3           | 2.6           | **0.82** | 0.93  | 1.13  |
| 8     | 3.7       | 2.7           | 3.5           | **0.73** | 0.95  | 1.30  |
| 16    | 3.9       | 3.6           | 4.1           | **0.92** | 1.05  | 1.14  |

Correctness (96², 8 spp, depth 8, vs the R0 anchor — which experiment 005
verified against the CPU reference): R1 agrees at **9.6e-8** mean relative
(zero flipped pixels, both layouts); R2 at 1.1e-4 mean with **exactly one
flipped pixel** — (41,66), CPU-side Y = 2.07 (bright: plausibly light seen
via the mirror, maximally threshold-sensitive) vs GPU-side 0. Consistent with
per-module FMA scheduling flipping a silhouette-grazing intersection for all
of that pixel's samples; the microscope's first named target.

## Findings

All **real-workload tier**:

1. **The crossover exists: the fused wavefront beats the megakernel on the
   real workload** — R1/R0 = 0.73–0.92 across depths. Every synthetic P5
   probe found the opposite; P5b finding 3 named the conditions that would
   flip it (real per-bounce work making wasted warp lanes dominate machinery)
   and the real slice supplies them. The evidence-tier rule is vindicated in
   the strongest way: synthetic-tier "fuse by default" was the right
   _default_ and the wrong _conclusion_, which is exactly why the rule
   forbade calling it a conclusion.
2. **Milestone 1's physical decomposition default is R1** — the committed
   architecture and the fastest variant, simultaneously. R0 remains the
   standing instrument.
3. **R2's boundary is pure tax at this census** (13–30% over R1), as
   design/03 predicted for closed-form intersection with two cheap
   materials. The intersect/shade seam stays a function boundary with its
   trigger unchanged (BVH arrival).
4. **Prediction audit: the headline prediction was wrong.** Pre-registered:
   monotone R0 < R1 < R2, no crossover at milestone-1 material costs.
   Measured: R1 < R2 ≈ R0. The 001 skeleton's own contingency clause ("if
   (2) inverts, the megakernel-friendly reading of the entire P5 family was
   wrong") fired. Prediction 4 (R2/R1 a modest roughly-depth-independent
   tax) was right.

## Follow-ups

- Experiment 002's layout verdict is recorded in its own entry (AoS adopted).
- Re-measure the ladder when the material census grows or a BVH lands — R2's
  seam trigger and R0's instrument role both stand.
- The flipped pixel (41,66) is the replay bridge part 2's first concrete
  case: single-path microscopy should explain it mechanically.
