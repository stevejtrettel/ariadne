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

Pending.

## Findings

Pending. (Tier when they arrive: **real-workload** — these settle the milestone-1
default until conditions change: material census growth, BVH arrival, hardware.)

## Follow-ups

Pending; at minimum, experiment 002 (record layout) runs on the winner, and the
seam-ladder triggers in design/03 get re-examined against the measured ratios.
