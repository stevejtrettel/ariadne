# 02 — Platform Probes (Milestone 0)

**Status:** Complete (probes run on the primary device 2026-07-17; results and
conclusions below). P6 (append contention) was not run: P3's queues appended up to
~950k items through one atomic counter with correct counts and competitive timings,
which answers the load-bearing part of its question.

Milestone 0 exists to replace guesses with numbers. Three representational decisions
downstream of it — the hot-record byte budget, the wavefront decomposition
granularity, and the queue idiom — currently rest on folklore about what WebGPU
dispatches and storage-buffer traffic cost. The probes measure exactly those costs on
real hardware, teach the platform idioms on disposable code, and give the WGSL mirror
of the sampling generator its home and its verification harness.

## What this milestone is, and is not

The probe _kernels_ are disposable by design: synthetic workloads, allowed to be ugly,
deleted without ceremony when they have answered their question. The _harness_ is not:
device initialization and capability reporting, the timing utilities, buffer readback
and comparison helpers — those survive into milestone 1 as the seed of the engine and
test infrastructure. The line between the two is kept explicit in the layout.

No rendering happens here. No scene, no film, no materials. Any probe that starts
wanting those things has drifted into milestone 1 and gets cut back.

## Measurement methodology

Prior art read 2026-07-17; sources in `docs/references/webgpu-platform.md`.

The facts that shape how we must measure:

- **`timestamp-query` is an optional feature and its results are quantized to 100 µs
  by default in Chrome** (a security mitigation; the un-quantized path needs the
  "WebGPU Developer Features" flag). Per-dispatch overhead is a microseconds-scale
  quantity — a single measurement is pure quantization noise.
- **Timestamp results are implementation-defined**; the literature's advice is to use
  them for _comparing techniques_, not as absolute truths, and to prefer throughput
  measurements where possible.

The rules that follow, binding on every probe:

1. **Measure aggregates, never singletons.** Every measured region is repeated K times
   inside one submission, sized so the region totals ≥ 10 ms; the per-item figure is
   total/K. This defeats quantization without requiring browser flags.
2. **Two clocks, always.** Wall-clock `submit → onSubmittedWorkDone` (universally
   available, includes queue overhead) and `timestamp-query` around passes (when the
   adapter offers it — detected, never required, per the device-tier principle).
   Disagreement between the clocks is itself information.
3. **Warm up, then take medians.** Discard first runs (pipeline compilation, clock
   ramp-up); report median of ≥ 5 repetitions, with min/max recorded.
4. **Every result row carries its context:** adapter info, limits, features, browser,
   date, and the probe's parameters. A number without its device is noise.
5. **Comparative conclusions only.** The curves and ratios transfer across devices;
   the absolute milliseconds do not. Decisions cite the shape, not the constant.

## The probes

Each probe states its question, method, output, and the decision it feeds.

### P1 — The WGSL sampling generator, verified

- **Question:** does the WGSL `pcg4d` mirror produce bit-identical output to
  `src/sampling/pcg4d.ts`?
- **Method:** a compute kernel evaluates the generator for a grid of sample keys and
  axes (including edge values: 0, 0xffffffff, the seeds and axes the TS tests use);
  readback compares u32 hash lanes and the f32 unit values against the TS first attempt.
  Exhaustive agreement required — one mismatch fails the probe.
- **Output:** pass/fail; the verified `sampling.wgsl` joins `src/sampling/`.
- **Feeds:** closes Milestone S's deferred item. Also our first end-to-end compute
  pipeline — device, pipeline, buffers, readback — i.e., the harness bootstrapping
  itself on a workload with a known answer.

### P2 — Dispatch overhead

- **Question:** what does one compute dispatch cost, and what does a pass boundary
  add? (The wavefront architecture spends dispatches per stage per bounce; this is
  its unit price.)
- **Method:** chains of K trivial dispatches (K = 16 … 4096) recorded into one
  encoder, in three variants: all in one compute pass; one pass per dispatch; one
  pass per dispatch with a (hazard-inducing) buffer dependency between consecutive
  dispatches. Time vs. K is fit for slope. Additionally: the cost of an
  **over-provisioned, mostly-idle launch** — a maximum-size grid (e.g. 2²⁰ threads)
  whose threads early-out against a counter reporting only M live items, swept
  M = 2²⁰ … 2⁶ — because pbrt-v4's wavefront renderer runs entirely on this
  strategy (see P3) and its viability here is an empirical question.
- **Output:** µs per dispatch for each variant; the cost curve of idle
  over-provisioned launches.
- **Feeds:** how finely transport can afford to be staged; the fusion-pressure
  constant behind "logical stages need not be physical kernels."

### P3 — The queue idiom, end to end

- **Question:** does the atomic-append → setup-kernel → indirect-dispatch chain work
  as the platform documents promise, and what does indirection cost over direct
  dispatch?
- **Method:** stage A appends a hash-selected subset of items to a queue
  (`atomicAdd` counter + write); stage B consumes it. Three consumption strategies,
  all verified against a CPU first attempt of the same hash selection (the sampling module
  again):
  - (a) **direct dispatch** with the count known to the CPU — the baseline, not
    available in real frames, present to price the others;
  - (b) **indirect dispatch** — a one-thread setup kernel converts the count to
    workgroup counts in an indirect-args buffer; stage B uses
    `dispatchWorkgroupsIndirect`;
  - (c) **max-launch + early-out** — stage B is dispatched at maximum queue
    capacity and threads beyond the live count exit immediately. This is pbrt-v4's
    strategy: it never reads queue sizes back because that "would require
    synchronization with the GPU"; excess threads simply exit. pbrt's platform
    (CUDA launch semantics) pushed it there — WebGPU has indirect dispatch natively,
    so for us this is a measured choice, not a forced one.
- **Output:** correctness pass/fail; per-stage cost of (b) and (c) relative to (a),
  across live-fraction sweeps (queues nearly full → nearly empty, the shape of a
  frame as paths terminate bounce by bounce).
- **Feeds:** validates the load-bearing idiom of the entire wavefront design —
  count, convert, dispatch, all device-side, in one encoder. This is the probe that
  must not merely run but be _understood_; its code becomes the tutorial for every
  queue in milestone 1.

### P4 — The bandwidth curve (the hot-record budget)

- **Question:** what does streaming a per-path record through a stage actually cost,
  as a function of record size?
- **Method:** N ≈ 2²⁰ records of sizes {16, 32, 48, 64, 96, 128} bytes; a kernel
  reads each record, does trivial ALU, writes it back (read-modify-write, the
  wavefront stage pattern). Per-size timing → effective GB/s and ns per record.
  Minor sweeps: workgroup size {64, 128, 256}; and for the 64-byte record, layout —
  AoS (one struct array) vs. SoA (one array per field) vs. chunked hybrid (fields
  clustered by access). pbrt stores all queue items SoA for access coherence; the
  platform doc's storage-buffer-count floor limits how far full SoA can go here, so
  the hybrid's standing is worth a number.
- **Output:** the cost-vs-bytes curve, and where it bends; the layout deltas at
  64 bytes.
- **Feeds:** design/01's open question 2 — the ≤ 64-byte hot-record target gets
  either confirmed, tightened, or relaxed by this curve.

### P5 — Megakernel vs. split stages under divergence

- **Question:** how much does a kernel split cost (state out + state in + dispatch)
  versus how much does it save (coherence) — as a function of divergence?
- **Method:** a synthetic bounce loop over the P4 record: each "bounce," a
  hash-driven branch sends each item down a cheap path or an expensive path
  (divergence fraction swept 0 % … 50 %). Variant A: one kernel loops all bounces.
  Variant B: the loop is split into two kernels communicating through double-buffered
  queues (the P3 idiom). Same total work, same records, timed across the divergence
  sweep.
- **Output:** crossover curve — at what divergence (if any) splitting wins, and the
  flat tax it pays when it doesn't.
- **Feeds:** the initial wavefront decomposition of milestone 1 — how many stages,
  which ones, what deserves fusing. (pbrt-v4's lesson that "wavefront is a spectrum
  of decompositions" made quantitative for our platform.)

### P6 (stretch) — Append contention

- **Question:** does a single atomic queue counter serialize under heavy append
  pressure, or is hardware aggregation good enough?
- **Method:** all threads append vs. 1-in-K threads append, one shared counter;
  throughput comparison. pbrt leans on the hardware aggregating atomic adds across a
  thread group; whether Metal-via-WebGPU does the same is exactly the hypothesis
  under test. Only if P3/P5 leave the question feeling load-bearing.

## Harness shape

```
probes.html            second Vite page, alongside index.html
src/probes/
  README.md            what each probe measures and how to run it
  harness/             SURVIVES: device init + capability report, timing
                       (dual-clock, aggregate-K, median), readback/compare helpers
  p1-sampling-mirror/  …one folder per probe: kernel WGSL + driver TS (DISPOSABLE)
src/sampling/sampling.wgsl   lands here once P1 passes
```

Runs manually in Chrome via `npm run dev` → `/probes.html`; each probe renders its
result rows on the page and as copyable JSON. Results are transcribed into the
**Results** section below, device-stamped. (No CI, no headless automation yet — that
machinery is not worth building for a milestone whose output is a handful of numbers
read by humans.)

## Acceptance

Milestone 0 is done when: P1 is bit-exact and `sampling.wgsl` is merged; P2–P5 have
produced their numbers on the primary dev machine (Apple silicon / Metal / Chrome)
and the Results section below records them; and the three downstream decisions (record
budget, decomposition granularity, queue idiom) each cite a probe number instead of a
guess.

## Results

**Device row 1** — 2026-07-17, Apple silicon (`apple metal-3`), Chrome 150.0.7871.125
(new headless), macOS, features: `core-features-and-limits`, `timestamp-query`
(quantized; wall-clock aggregate-K was the effective instrument throughout — GPU
timestamps under quantization read 0.0 and were discarded).

**P1 — sampling mirror.** PASS, bit-identical across all 4159 cases including u32
extremes. `src/sampling/sampling.wgsl` is verified against the TypeScript
implementation.

**P2 — dispatch overhead** (slope over K=512→4096):

| variant                     | µs / dispatch |
| --------------------------- | ------------- |
| one pass, K dispatches      | 3.6           |
| pass per dispatch           | 5.8           |
| pass per dispatch, hazarded | 5.1           |

Over-provisioned max-capacity launches (2²⁰ threads / 4096 workgroups): **~31 µs
full, ~25 µs nearly-empty** — idle workgroups are cheap but the launch itself has a
capacity-proportional floor.

**P3 — queue idiom.** Correctness: PASS for all 12 strategy × live-fraction
combinations (count and order-independent checksum vs the CPU first attempt). Cost per
produce→consume step over N=2²⁰ items, µs:

| live fraction | direct (baseline) | indirect | max-launch |
| ------------- | ----------------- | -------- | ---------- |
| 0.9           | 300\*             | 181      | 184        |
| 0.5           | 109               | 144      | 131        |
| 0.1           | 131               | 159      | 162        |
| 0.01          | 87                | 122      | 119        |

(\* outlier median, first-measured configuration.) Indirect and max-launch are
equivalent within noise at every fill level; both pay ~30–40 µs per step over the
(unrealizable) CPU-known baseline. No crossover exists to exploit.

**P4 — bandwidth curve** (2²⁰⁄₂ records, read-modify-write, effective 105–150 GB/s
throughout):

| record        | ns / record | note        |
| ------------- | ----------- | ----------- |
| AoS 16 B      | 0.30        |             |
| AoS 32 B      | 0.43        |             |
| AoS 48 B      | 0.72        |             |
| AoS 64 B      | 1.16        |             |
| AoS 96 B      | 1.84        |             |
| AoS 128 B     | 2.43        |             |
| SoA×4 64 B    | 0.83        | −28% vs AoS |
| hybrid×2 64 B | 0.88        | −24% vs AoS |

Roughly linear beyond 32 B: each extra 16 B costs ~0.35–0.40 ns/record ≈ +0.4 ms per
million-path stage pass. Chunked hybrid recovers nearly all of full SoA's advantage
with half the bindings.

**P5 — megakernel vs classified wavefront** (2¹⁹ items, 8 bounces; agreement PASS at
every fraction, both variants also PASS vs the CPU first attempt at small N):

| divergence | mega ms/frame | wavefront ms/frame | ratio |
| ---------- | ------------- | ------------------ | ----- |
| 0%         | 3.68          | 4.80               | 1.31  |
| 1%         | 3.68          | 4.83               | 1.31  |
| 5%         | 3.88          | 4.80               | 1.24  |
| 25%        | 4.38          | 4.98               | 1.14  |
| 50%        | 4.35          | 5.05               | 1.16  |

The split's flat tax is ~31%; rising divergence narrows it to ~14% but **never
crosses over** on this workload.

Interpretation, carefully. For a two-way branch with random assignment, subgroup-level
divergence _saturates_ early: the probability that a 32-wide subgroup is branch-pure is
$(1-f)^{32} + f^{32}$ — already ~10⁻⁴ at f = 0.25 — so the 25% and 50% rows measure
essentially the same fully-mixed regime, which is why they coincide. The sweep
therefore covered the full range of two-way divergence; 50% is not "small." What the
toy _understates_ is that real tracers do not have two-way divergence. They have
(1) **N-way material dispatch** — dozens of shaders, a subgroup paying the union of
every shader present in it after rays decorrelate; (2) **liveness divergence** — P5
kept every path alive all 8 bounces, while real paths die off per bounce and a
megakernel warp runs as long as its longest-lived thread, which is the occupancy rot
that wavefront compaction exists to fix; and (3) **register pressure** — a megakernel
allocates worst-case registers across all materials permanently, and P5's kernels
were tiny. These three (per Laine et al. 2013, `docs/references/wavefront.md`) are exactly
where wavefront historically wins. Read the result as "do not split for coherence
alone; fuse by default at milestone 1's scale (2–3 materials, short paths); re-measure
with real materials, real termination, and real register budgets as the census grows,"
not "megakernel forever."

**P5b — termination and N-way dispatch** (follow-up probe, same device, 2026-07-17).
P5's two faithfully-synthesizable omissions added: per-bounce stochastic termination
(megakernel loops with early exit; wavefront maintains a dense double-buffered live
queue — the real architecture shape) and 8-way material dispatch with heterogeneous
costs (one coherent indirect dispatch per class; 13 passes per bounce). Register
pressure deliberately not faked. Both variants verified against a fresh CPU first attempt
(termination + classes in the first attempt), full-N agreement at every config:

| config              | mega ms | wavefront ms | ratio |
| ------------------- | ------- | ------------ | ----- |
| 8-way, no term.     | 4.65    | 8.68         | 1.87  |
| 2-way, survival 0.8 | 4.08    | 6.10         | 1.50  |
| 8-way, survival 0.9 | 4.00    | 6.93         | 1.73  |
| 8-way, survival 0.8 | 3.90    | 5.75         | 1.47  |
| 8-way, survival 0.7 | 3.60    | 4.83         | 1.34  |

Three findings:

1. **N-way dispatch alone made the wavefront _worse_** (1.31 binary → 1.87 8-way at
   no termination). A megakernel warp's cost is set by its most expensive thread
   whether there are 2 classes or 8, so finer classes bought no coherence the binary
   case didn't already forfeit — while the wavefront paid 8 dispatches plus
   classification per bounce. Class-sorting pays only when per-class costs are
   recovered by purified subgroups doing _expensive_ work.
2. **Termination closes the gap monotonically** (1.87 → 1.73 → 1.47 → 1.34 as
   survival drops): dense-queue compaction is a real effect. But it never crossed
   1.0, and the mathematics says why: a 32-wide warp runs to the max of 32 geometric
   lifetimes, $\mathbb{E}[\max] \approx \ln 32 / \ln(1/s)$ — ≈ 10 bounces at
   s = 0.7, i.e. above our 8-bounce cap — so megakernel warps run essentially the
   whole frame with ~40% mean lane liveness. The megakernel _is_ burning ~2× lane
   work; on this ALU-cheap workload the burned lanes simply cost less than the
   wavefront's queue traffic and dispatch machinery.
3. **What would flip it, precisely:** per-bounce work expensive enough that wasted
   lanes dominate machinery (real materials, texture fetches), deeper path budgets
   (the warp-max argument saturates at B while compaction keeps paying), and
   register pressure (unmeasurable synthetically). The milestone-1 slice has none
   of these at scale — it sits firmly in megakernel-friendly territory.

Prediction audit, for honesty: the P5b hypothesis was that termination might
produce a crossover. It moved the needle exactly as predicted and still lost — the
machinery cost was underestimated. The number that survives: **even a maximal
13-pass-per-bounce split with dense compaction and class sorting costs only ~1.3–1.9×
a megakernel** — the split tax is bounded and modest, so keeping clean stage
boundaries is cheap insurance even while fusing by default.

**P5c — the optimization ladder** (same device, 2026-07-17): why the wavefront is
slow, decomposed by applying candidate optimizations cumulatively at the realistic
config (8-way, survival 0.8). Every rung verified against the P5b CPU first attempt _and_
the megakernel's full-N output, with output buffers poisoned before each correctness
run (see the lesson below). Reference megakernel: 3.88 ms/frame.

| rung                                                               | ms/frame | ratio vs mega |
| ------------------------------------------------------------------ | -------- | ------------- |
| R0 — P5b wavefront as-is (13 passes)                               | 6.63     | 1.71          |
| R1 — 8 material dispatches in one pass                             | 6.10     | 1.57          |
| R2 — classification-at-production (4 passes/bounce, no live queue) | 6.00     | 1.55          |
| R3 — R2 + hybrid×2 record layout                                   | 6.65     | 1.72          |
| R4 — R3 + subgroup-aggregated appends                              | 6.80     | 1.76          |

Findings:

Epistemic status of everything below: **observations on a synthetic workload that
looks nothing like a real path tracer's load** (owner-flagged). They set milestone
1's _defaults_ and rank hypotheses; none of them closes a question. Every finding
that shaped a design choice gets re-tested when real materials, geometry, and
termination exist — the shelf-life and evidence-tier rules of design/00.

1. **Default-adopted idioms:** pass packing (R1) and classification-at-production
   (R2) both measured as wins _and_ both simplify the architecture — fewer passes,
   no separate classify stage, no live queue. R2's shape (producers append directly
   into the next stage's typed queues) is milestone 1's default queue idiom; its
   case is partly structural (matches pbrt), so it rests on more than this number.
2. **Default-deferred: hybrid layout for queue-indexed state.** P4's 24% layout win
   _inverted_ into an 11% loss here. Plausible mechanism: P4 streamed records
   densely (thread i reads record i); this wavefront reaches records through queue
   indices — scattered — so a split layout touches two separated regions per item.
   Working hypothesis, not law: **layout is access-pattern-conditional** —
   hybrid/SoA where data streams densely, AoS for randomly-indexed stationary
   state. Real records with real per-stage field access could shift this either
   way; re-measure in milestone 1.
3. **Default-deferred: software subgroup aggregation.** No benefit over plain
   atomics on this hardware and this append pattern (consistent with hardware
   already aggregating atomic adds). Measured on top of the regressed R3 layout,
   through an 8-class loop — a leaner single-queue aggregation on a real
   append-heavy stage deserves its own test before this technique is shelved.
4. **The residual 1.55× is the true price of stage boundaries on ALU-light work:**
   per-bounce DRAM round-trips of record state that a megakernel keeps
   cache-resident. No amount of dispatch/queue tuning removes it — only fewer
   boundaries (fusion), smaller records, or more work per byte (real materials).
5. **The identified overlooked approach, for a future probe or milestone 1 itself:**
   our wavefront keeps records _stationary_ and passes indices through queues —
   which is what makes access scattered. pbrt instead stores **the records in the
   queues** (SoA work queues): items move, access stays dense, and the SoA layout
   win presumably returns. Moving 64 B per item per bounce costs bandwidth we
   already pay for the round-trip; density is the free part. This is the strongest
   remaining lead on the wavefront's efficient frontier.

Verification lesson encoded in the probe driver: **poison output buffers before
every correctness run.** R4's first attempt failed shader compilation (Tint
requires subgroup builtins in provably subgroup-uniform control flow), every
dispatch no-op'd — and the correctness check "passed" on the previous rung's stale
results in the shared buffers. Only the uncaptured-error log told the truth. A
variant that runs nothing must read back zeros, never inherited plausibility.

## Conclusions feeding milestone 1

1. **Queue consumption: use indirect dispatch.** Tied with max-launch on cost, and
   its price does not scale with queue capacity (max-launch's ~25 µs idle floor
   does). The P3 WGSL is the reference implementation.
2. **Hot record: 64 B remains a sound target** (~1.2 ms per million-path stage at
   AoS, ~0.9 ms hybrid); every 16 B costs ~0.4 ms per million-path stage — a
   concrete price for any field that wants residency.
3. **Layout: conditional on access pattern** (P5c revised P4's headline). Chunked
   hybrid/SoA where data is densely streamed — which favors records living _in_
   the queues, pbrt-style — and AoS for stationary state reached through scattered
   indices. "Hybrid by default" holds only if milestone 1 adopts
   records-in-queues; if records are stationary and indexed, AoS.
4. **Decomposition: start coarse, keep the seams.** Split stages where the
   algorithm requires it (intersection/shading boundaries, queue handoffs), not for
   coherence speculation. P5b hardened this well beyond P5: even with dense
   compaction, class sorting, and realistic termination, the maximal split never
   beat the megakernel on ALU-scale work — but its tax was bounded at ~1.3–1.9×, so
   clean stage boundaries are cheap insurance for the day materials get expensive,
   paths get deep, and register pressure gets real. Re-measure then (the standing
   rule in design/00).
5. **Platform validation lessons now encoded in the harness:** explicit shared
   bind-group layouts (`layout: 'auto'` no-ops full-set bind groups), query sets
   ≤ 4096, indirect-args buffers in their own bind group (writable-storage and
   indirect use may not share a pass), and an uncaptured-error listener always on —
   validation errors otherwise no-op silently while "results" keep flowing.
