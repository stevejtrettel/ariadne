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

**Device row 1** — 2026-07-17, Apple silicon (`apple metal-3`), HeadlessChrome
150.0.0.0, macOS; R-ladder probe, 256², depth 8, ms per 1-spp wave, both
wavefront variants, layouts emitted by the record-layout utility from one spec
(the utility's forcing test: no hand edits were needed — passed).

| variant | AoS | hybrid×2 | hybrid/AoS |
| ------- | --- | -------- | ---------- |
| R1      | 2.8 | 2.8      | **1.000**  |
| R2      | 3.2 | 4.4      | **1.375**  |

Also measured incidentally, and it matters: the hybrid binding scheme needs
**10 storage buffers per stage**, over the 8-buffer portable floor — the
platform doc's warning observed live (the device now requests the adapter's
higher limit under detect-and-exploit; this adapter offers exactly 10).
Correctness: both layouts bit-agree with each other per variant (identical
correctness metrics vs R0).

## Findings

All **real-workload tier**:

1. **Prediction wrong: hybrid does not win even with records-in-queues.**
   Dead tie on R1; 37% _worse_ on R2. Mechanism hypothesis (refining P5c's
   access-pattern-conditional rule): these kernels read and write the _whole_
   record, so chunking saves no bandwidth — P4's hybrid win came from dense
   streaming of _partial_ field accesses, a pattern the milestone-1 kernels
   simply do not have. Chunk-stream overhead and doubled bindings are pure
   cost. The rule sharpens to: **layout follows field-access selectivity,
   not just access density** — hybrid/SoA pays only when stages touch field
   subsets.
2. **AoS is adopted for the milestone-1 record** — faster-or-equal, half the
   bindings, and it fits the 8-buffer portable floor that hybrid violates.
   Hybrid is default-deferred (second time, new mechanism) with a named
   reopening condition: the first stage that reads a strict subset of the
   record (R2's intersect nearly qualifies today; a fatter record with
   media pdfs would qualify more).
3. **The record-layout utility passed its forcing test**: both layouts, one
   spec, no hand edits, correctness identical.

## Follow-ups

- Reopen on field-access selectivity (finding 2's condition), not on a
  calendar.
- The floor-violation datum feeds any future binding-budget planning
  (design/06's device-tier posture).
