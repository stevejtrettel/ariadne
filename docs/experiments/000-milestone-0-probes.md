# 000 — Milestone 0 Platform Probes (P1–P5c)

**Date / device:** 2026-07-17, Apple silicon (`apple metal-3`), Chrome 150.0.7871.125
(new headless), macOS.
**Code:** `src/probes/` (harness + p1…p5c).
**Feeds:** `docs/design/02-platform-probes.md`, which holds the full methodology,
results tables, and conclusions — these experiments predate this folder's
convention, so design/02 remains their record of authority and this entry is the
index.

Summary of what each measured and found (all findings **synthetic-tier**):

- **P1 — WGSL sampling mirror:** bit-identical to the TypeScript implementation
  across 4159 cases. (Correctness, not timing; this one is settled, not
  synthetic-tier: it's the real code.)
- **P2 — dispatch overhead:** ~3.6 µs/dispatch in-pass, ~5.8 µs with a pass
  boundary; over-provisioned mostly-idle launches ~25–31 µs with a
  capacity-proportional floor.
- **P3 — queue idiom:** append → setup → indirect dispatch verified against a CPU
  first attempt at four fill levels; indirect ≈ max-launch in cost; indirect chosen as
  default (cost independent of queue capacity).
- **P4 — bandwidth curve:** ~0.30→2.43 ns/record from 16→128 B (dense streaming);
  SoA/hybrid ≈ 25% faster than AoS at 64 B _for dense access_.
- **P5 — megakernel vs wavefront (binary divergence):** split tax ~31%, narrowing
  to ~14% at high divergence; no crossover. Two-way random mixing saturates
  subgroup divergence by f ≈ 0.25.
- **P5b — + termination and 8-way dispatch:** termination narrows the gap
  monotonically (compaction is real), N-way alone widens it; no crossover; warp
  lifetime = max of 32 geometric lifetimes explains why (≈ ln 32 / ln(1/s)
  bounces).
- **P5c — optimization ladder:** pass packing and classification-at-production
  default-adopted; hybrid layout inverted under scattered queue-indexed access
  (default-deferred, access-pattern-conditional hypothesis); software subgroup
  aggregation no benefit here (default-deferred); residual ≈ 1.55× = per-bounce
  DRAM round-trip of record state. Strongest open lead: records-in-queues
  (pbrt-style SoA work queues) to restore dense access.

Prediction audits worth remembering: P5b's termination hypothesis moved the
needle exactly as predicted yet produced no crossover (machinery cost
underestimated); P5c's hybrid-layout rung was expected to win and lost
(access-pattern dependence discovered).

Hard verification lessons, now encoded in harness and rules: `layout: 'auto'`
silently no-ops shared bind groups; query sets cap at 4096; writable-storage and
indirect use of one buffer cannot share a pass; `enable` directives must lead the
module; subgroup builtins demand provably-uniform control flow; and correctness
runs must poison output buffers or a broken variant can "pass" on stale results.

## Follow-ups

- Records-in-queues experiment (or adopt directly in milestone 1's design and
  measure there).
- Re-measure megakernel-vs-wavefront, layout, and subgroup aggregation on the
  real milestone-1 workload — every P5-family finding is synthetic-tier.
