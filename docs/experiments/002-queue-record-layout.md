# 002 — Queue record layout on the real slice: AoS vs chunked hybrid

**Date / device:** pending — runs after experiment 001, on its winning wavefront
variant. Skeleton drafted 2026-07-17 so the prediction is on record.
**Code:** the milestone-1 wavefront tracer, with the record-layout utility emitting
both layouts from one field description (this experiment doubles as that utility's
forcing test).
**Feeds:** `docs/design/03-wavefront-decomposition.md` (open constant: queue record
layout) and `docs/design/05` (hot record). Resolves P5c's access-pattern-conditional
layout hypothesis on a real workload.

## Question

With records moving _through_ queues (dense consumption restored by design), does
the chunked-hybrid layout recover its P4 dense-streaming advantage over AoS on the
real slice?

## Prediction

Written 2026-07-17. P4 measured hybrid ≈ 24% faster than AoS at 64 B under dense
streaming; P5c saw that invert to an 11% loss when records were stationary and
reached through queue indices (scattered). Records-in-queues makes consumption
dense again, so: **hybrid beats AoS on record-heavy stages, by 10–25%** —
somewhat less than P4's clean number because a real stage mixes record traffic
with scene access, spectral math, and film writes. If hybrid fails to win here
too, the access-pattern hypothesis is wrong or incomplete, and the layout
default falls back to AoS everywhere until profiled further.

## Method

- Same discipline as 001: shared math library, bit-identical images across layout
  variants (layout must not change arithmetic), poisoned buffers, error surfacing
  on, dual-clock aggregate-K medians, ratios not milliseconds.
- The layout swap is generated, not hand-written: one field description in the
  record-layout utility emits both WGSL struct/accessor forms and both TypeScript
  offset maps. Any hand-edit to make a layout work is a finding against the
  utility's design.
- Sweep: layout {AoS, hybrid×2} at the 001-winning decomposition, depth 8;
  per-stage timing breakdown so the effect localizes to record-heavy stages.

## Results

Pending.

## Findings

Pending. (Tier when they arrive: **real-workload** for the milestone-1 record;
the conditional rule "hybrid/SoA where dense, AoS where scattered" gets its first
real test.)

## Follow-ups

Pending; the hot-record doc (design/05) inherits the measured per-byte and
per-layout costs.
