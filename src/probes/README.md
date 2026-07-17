# src/probes — Milestone 0 Platform Probes

The measurement harness and probes of `docs/design/02-platform-probes.md`: the code that
turns WebGPU's costs (dispatch overhead, storage bandwidth, queue idioms, the
megakernel/wavefront trade) into numbers on real hardware.

**Run:** `npm run dev`, open `http://localhost:5173/probes.html` in Chrome, click a
probe (or "Run all"). Results render on the page and accumulate in the JSON box,
stamped with the adapter/browser context; transcribe them into the Results section of
`docs/design/02-platform-probes.md`. For un-quantized GPU timestamps enable
chrome://flags/#enable-webgpu-developer-features — but the probes are designed
(aggregate-K regions, dual clocks) to produce valid numbers without it.

**Layout — the line between disposable and durable:**

- `harness/` **survives** into milestone 1: device acquisition + capability report
  (`device.ts`), dual-clock aggregate timing (`timing.ts`), buffer creation/readback
  (`buffers.ts`), device-stamped reporting (`report.ts`).
- `p1…p5/` are **disposable**: each folder is one probe (WGSL kernel + TS driver),
  deleted without ceremony once its question is answered and recorded.

**The probes** (full rationale in design/02):

- **P1** — verifies `src/sampling/sampling.wgsl` bit-for-bit against the TypeScript
  sampling module. Correctness gate; no timing.
- **P2** — µs per dispatch (one pass / pass per dispatch / dependent passes) and the
  cost of over-provisioned mostly-idle launches.
- **P3** — the queue idiom end to end: atomic-append → setup kernel → indirect
  dispatch, vs CPU-known direct dispatch, vs max-launch + early-out. Its WGSL is
  written as the tutorial for every queue in milestone 1.
- **P4** — the record-size bandwidth curve (16→128 B) plus AoS/SoA/hybrid layout
  deltas at 64 B. Feeds the hot-record budget.
- **P5** — a synthetic 8-bounce transport loop with hash-driven cheap/expensive
  divergence, run as one megakernel vs classified two-queue wavefront, swept over
  divergence fraction. Feeds milestone 1's stage decomposition.
- **P5b** — P5 plus the two axes it omitted that synthesize faithfully: per-bounce
  stochastic termination (dense double-buffered live queue vs megakernel early-exit)
  and 8-way material dispatch (one coherent indirect dispatch per class). Register
  pressure deliberately not faked. Sharpened the fuse-by-default verdict.

Probes with a correctness component (P1, P3, P5) verify against TypeScript oracles
built on `src/sampling` — the CPU reference discipline applied to the probes
themselves.
