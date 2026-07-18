# src/probes — Platform Probes and Twin-Parity Verification

The measurement harness and probes of `docs/design/02-platform-probes.md` (the code
that turns WebGPU's costs into numbers on real hardware), plus the twin-parity
runner of `docs/design/06-cpu-gpu-twin.md` (the generic tiered comparator that
executes each domain module's mirror-test manifest on the GPU).

**Run:** `npm run dev`, open `http://localhost:5173/probes.html` in Chrome, click a
probe (or "Run all"). Results render on the page and accumulate in the JSON box,
stamped with the adapter/browser context; transcribe them into the Results section of
`docs/design/02-platform-probes.md`. For un-quantized GPU timestamps enable
chrome://flags/#enable-webgpu-developer-features — but the probes are designed
(aggregate-K regions, dual clocks) to produce valid numbers without it.

**Headless run** (how experiment 003 was executed; works for any probe):

```sh
npm run dev &   # note the port
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless=new --enable-unsafe-webgpu --enable-logging=stderr \
  --user-data-dir=/tmp/chrome-probe-profile \
  "http://localhost:<port>/probes.html?autorun=<label-prefix>" 2>&1 |
  grep "PROBE"
```

`?autorun` with no value runs everything; a value selects probes whose label
starts with it (e.g. `?autorun=Parity`). The page prints every result row to
the console prefixed `PROBE`, emits the full device-stamped JSON between
`PROBES_JSON_BEGIN/END` sentinels, and closes itself so the browser exits.
(macOS has no `timeout`; `perl -e 'alarm shift; exec @ARGV' 60 …` is the
watchdog idiom.)

**Layout — the line between disposable and durable:**

- `harness/` **survives** into milestone 1: device acquisition + capability report
  (`device.ts`), dual-clock aggregate timing (`timing.ts`), buffer creation/readback
  (`buffers.ts`), device-stamped reporting (`report.ts`), and the twin-parity
  runner (`parity.ts` — consumes the `mirror.ts` manifests that domain modules
  export; tiers: exact / ulp-bounded / relative, per design/06).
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
- **P7** — the film-splat idiom for the light tracer's contended film
  (design/09 decision 3; results in experiments/009): unsafe baseline vs
  CAS-f32 vs fixed-point u32 (± subgroup pre-aggregation) over synthetic
  hotspot sweeps and a **replayed real splat stream** from the CPU reference
  light tracer on cornell-glass. f64 oracle, bytewise determinism check,
  quantum-scale/overflow sweep. Verdict: fixed-point u32 + per-wave resolve.

Probes with a correctness component (P1, P3, P5) verify against TypeScript oracles
built on `src/sampling` — the CPU reference discipline applied to the probes
themselves.
