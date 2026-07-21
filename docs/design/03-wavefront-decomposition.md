# 03 — Wavefront Decomposition: stages, queues, and the seam ladder

**Status:** Accepted (owner approval 2026-07-17). **Decomposition default
decided by experiment 001 (same date): R1, the one-fused-stage-per-bounce
wavefront, in AoS layout (experiment 002)** — which measured _faster than the
megakernel_ on the real slice (R1/R0 = 0.73–0.92 across depths): the
crossover no synthetic probe found exists on the real workload, so the
committed architecture and the fastest variant coincide. R0 stays the
standing instrument; R2's boundary measured as pure tax at this census
(13–30% over R1), so the intersect/shade seam stays functional with its BVH
trigger unchanged. Layout: AoS adopted — hybrid tied on R1, lost 37% on R2,
and violates the 8-storage-buffer portable floor; reopening condition is
field-access _selectivity_ (see experiment 002, finding 1).

The identity document committed Ariadne to wavefront-native execution; milestone 0
measured what stage boundaries cost on this platform and found the split tax bounded
(~1.3–1.9× on ALU-light synthetic work) but never repaid at milestone-1 scale. This
document fixes how milestone 1 decomposes transport into kernels: which logical
boundaries become physical, what flows through the queues, how the megakernel
commitment is instrumented rather than relitigated, and how future splits stay
documented and triggerable rather than rediscovered.

## The framing: the megakernel is an instrument, not a candidate

Written down before any real-workload number exists, so the numbers cannot quietly
renegotiate a commitment: **wavefront-native execution is settled** (identity doc);
what is open is only its granularity. Milestone 1 builds and maintains a megakernel
variant (R0 below) alongside the wavefront — as the baseline-cost instrument for
experiments and as the re-measurement vehicle the shelf-life rule demands — and its
number is read as _the price we knowingly pay for the architecture_. If that price
comes back large, the response is coarser fusion within the wavefront, not
abandonment of queues. The CPU reference plays the same standing-companion role for
correctness; the megakernel plays it for cost.

## Problem statement

The slice's logical stages are fixed by the algorithm: generate camera rays;
intersect; shade (BSDF sampling, NEE light sampling with MIS, Russian roulette);
shadow-ray visibility; film accumulation. Each logical boundary promoted to a
kernel boundary costs one DRAM round-trip of record state per bounce (P5c's
residual 1.55× was exactly this) plus dispatch machinery (~3.6–5.8 µs, P2); what a
boundary buys — divergence isolation, register relief, latency hiding — depends on
workload properties milestone 1 mostly lacks. The open questions:

1. Which boundaries are physical in milestone 1 (the R-ladder below)?
2. What flows through the queues — moving records, or stationary records plus
   index queues?
3. How do the boundaries we do _not_ materialize stay cheap to materialize later
   (the seam ladder)?

## Requirements

**The slice.** Closed-form intersection against 2–3 analytic primitives; two cheap
materials (diffuse, non-dispersive specular); one area light; short paths. On
Laine's divergence taxonomy — N-way material serialization, register pressure,
termination — the first two are absent at this scale; only termination compaction
is real from day one.

**The machinery must exist honestly.** Whatever the granularity, milestone 1 must
exercise the load-bearing idioms on real transport: atomic-append queues, the
setup-kernel → indirect-dispatch chain (P3's reference implementation), per-bounce
compaction by construction (double-buffered survivor queues), whole-frame
single-encoder recording with a fixed bounce loop (no CPU readback — pbrt's "the
CPU has no visibility into the state of the ray-tracing calculations" is our
platform's rule too), and queue telemetry.

**Future splits must be named, not foreclosed.** The material census will grow;
BVHs, media, and expensive emitters will arrive; each brings the workload
properties that historically justify finer splits. The architecture keeps those
boundaries as clean function seams with named triggers (the seam ladder), so
splitting later is a mechanical promotion, not a redesign.

## Prior art

Read from sources 2026-07-17; annotations in `docs/references/wavefront.md`.

**Laine et al. 2013.** Three stages: a queue-less **logic kernel** swept over the
entire path pool (all bookkeeping), per-material kernels (expensive materials own
one; simple ones share; assignment hand-tuned and an "open problem"), lean ray-cast
kernels. Path state stationary (212 B SoA), queues carry indices; dense access is
recovered because the logic kernel walks the pool in order. Terminated paths are
regenerated in place to keep the pool full. Wavefront beat their megakernel 36–221%
— and the 36% came from a _single-material_ scene, i.e. **register pressure alone
paid for the split** (lean ray casts regain latency hiding). Megakernel thread
utilization 23% vs wavefront 53% on the material-heavy scene.

**pbrt-v4.** Roughly eight stages per bounce connected by typed queues through
which **records move** (RayWorkItem carries ray, depth, wavelengths, pixel index,
throughput/pdf spectra, previous-vertex context) — but explicitly hybrid: stages
are fused "to reduce the amount of memory traffic," and _pixel-lifetime_ state
(film, sample state, VisibleSurface) lives in a stationary SoA store rather than
riding queues, with hot fields (wavelengths) deliberately duplicated into queue
records because post-shuffle reads from the stationary store "would be highly
incoherent" while queue-record loads "are coherent across the thread group."

**Cycles X.** The finest shipped decomposition (six intersect + nine shade kernels)
plus an explicit scheduling layer: path state stationary in SoA, index arrays
built per kernel, and **bucket-sort passes ordering path indices by shader**
before surface shading — coherence bought with sort kernels. The same roster still
ships `integrator_megakernel`: granularity is treated as a scheduling choice, not
an identity.

**Synthesis.** On _whether_ to split for real workloads, prior art is unanimous,
and the two decisive forces are Laine's: expensive N-way materials and register
pressure. On _what flows through queues_, prior art is genuinely split — pbrt
moves bounce-lifetime records; Laine and Cycles keep records stationary and buy
dense access back structurally (whole-pool sweeps; sort passes). No surveyed
system moves pixel-lifetime state through queues. Two transferable principles:
**residence follows state lifetime** (bounce-scoped state in queues, pixel-scoped
state stationary), and **coherent access is worth paying for** — each system just
pays differently.

## Proposal

**1. The candidate ladder.** Variants sharing one WGSL math library (intersection,
materials, NEE/MIS, sampling, spectral — the same functions the CPU reference
mirrors), differing only in plumbing:

- **R0 — megakernel** (instrument): bounce loop inside one kernel, no queues.
  Suffers warp-lifetime rot (a warp runs to the max of 32 geometric lifetimes,
  ≈ ln 32 / ln(1/s) bounces) but pays zero machinery. Maintained permanently.
- **R1 — one stage per bounce** (candidate): raygen kernel fills the initial ray
  queue; per bounce, one kernel does intersect + shade + inline shadow test and
  appends survivors to the next bounce's queue (double-buffered). The minimal
  honest wavefront: per-bounce compaction, indirect dispatch, real queues.
- **R2 — two stages per bounce** (candidate): intersect appends hits to a hit
  queue (misses handled in place); shade consumes hits, does NEE with inline
  shadow test, appends survivors to the next ray queue. The intersect/shade
  boundary is the one Laine's register-pressure argument bites first — leaning
  traversal-shaped code separated from shading-shaped code.
- **R2t — typed material queues** (documented, not built): R2 with
  classification-at-production into per-material shade queues (the P5c R2 idiom).
  P5b predicts it loses at a two-cheap-material census; its trigger is in the
  ladder.
- **R3 — separate shadow/splat stage** (documented, not built): the
  Laine/pbrt-canonical split exists to batch expensive traversal; with
  closed-form visibility (~a dozen ALU ops) it is pure tax today. Kept as a
  function seam.

Experiment 001 (predictions registered in `docs/experiments/001-…`) measures R0,
R1, R2 on the real slice across path-depth settings and picks the wavefront
default; experiment 002 sweeps record layout on the winner. The losing wavefront
variant is deleted (its lesson recorded); R0 remains as standing instrument.

**2. The queue idiom: records-in-queues, scoped by state lifetime.**
Bounce-lifetime state — the hot record of design/05 — **moves through the
queues**, pbrt-style: appending a survivor writes the record into the next
stage's queue, so consuming threads read contiguous items and the P4 dense-access
regime (and its ~25% hybrid-layout win) applies. Pixel-lifetime state — film
accumulation, anything sample-scoped — lives in stationary per-pixel buffers that
only raygen and film-write stages touch. This diverges from Laine and Cycles
(stationary records + index queues) knowingly: their dense-access recovery
mechanisms are a whole-pool logic sweep and sort passes respectively — machinery
that costs more than it saves at our scale, on a platform where P5c already
measured the scattered-access penalty of stationary records reached through
queue indices (the layout-win inversion), and where moving 64 B per bounce costs
bandwidth the DRAM round-trip pays anyway (P5c finding 5). Reopening condition:
if hot-record size is ever forced well past the point where moving records beats
re-reading them — or if a Cycles-style sort stage arrives for other reasons — the
stationary variant gets measured on the real workload (experiment 001's method
section reserves this as an optional rung).

**3. The frame shape.** Fixed bounce loop; the whole frame's dispatch graph
recorded into one command encoder; every stage sized by the P3
setup-kernel → indirect-dispatch chain; queues double-buffered; no CPU readback
inside a frame. Film writes are plain read-add-stores (unidirectional: one
owner per pixel-sample).

**4. The seam ladder.** Every logical boundary, its milestone-1 status, and the
named condition that would materialize it. This table is maintained — new seams
are added as subsystems arrive, and a seam's promotion cites its trigger:

| seam                                      | status in milestone 1                                          | materialization trigger                                                                                                                                                                                              |
| ----------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| raygen / bounce loop                      | separate kernel (runs once per wave)                           | — (already physical; Laine found compact new-path execution pays even on GPU-cheap raygen)                                                                                                                           |
| intersect / shade                         | experiment 001 decides (R1 vs R2)                              | if fused: BVH arrival (traversal-shaped code + register relief — Laine's single-material 36%)                                                                                                                        |
| shade / shadow-visibility + splat         | function seam inside shade                                     | BVH (expensive traversal batching), media (transmittance estimation), or queue-fed sort-then-reduce film (envelope)                                                                                                  |
| shade / per-material typed queues         | function seam + material tag (R2t)                             | material census with expensive or register-heavy evaluators; re-measure per Laine's two factors                                                                                                                      |
| light sampling / shade                    | fused (Laine: split "easy" if needed)                          | complex emitters: many lights, portals, expensive emission distributions                                                                                                                                             |
| miss / emissive-hit handling              | fused into shade                                               | environment maps or many-light emission handling worth batching (pbrt separates both)                                                                                                                                |
| media sampling stage                      | absent                                                         | participating media milestone (pbrt orders it before escape/emission to batch through-media rays)                                                                                                                    |
| sort / compaction utility stage           | absent (compaction by construction)                            | only if typed queues stop sufficing at scale (Cycles' shader-sort is the model)                                                                                                                                      |
| path regeneration / persistent pool       | absent (per-wave fixed loop)                                   | occupancy rot in progressive rendering with deep paths (Laine regenerates in place; interacts with sample addressing)                                                                                                |
| dispersion collapse (design/04)           | code seam, flag bit reserved                                   | first dispersive material (not a kernel boundary; listed so the ladder is the one place seams live)                                                                                                                  |
| spectral running-pdf state (design/05)    | absent — scalar prev-pdf is exact                              | media with spectral extinction, or fluorescence: path pdfs become per-wavelength history products; ride pbrt-style rescaled ratios (+16–32 B, priced by P4; rescaling is f32-underflow protection, not convenience)  |
| unbounded per-segment decision addressing | absent — design/01's media slots suffice for homogeneous media | null-collision media: stochastic per-segment step counts exceed fixed bounce blocks — **invariant-bearing, needs design work** at the media milestone (per-(bounce, step) sub-addressing or a dedicated axis region) |

## Open constants — provisional commitments

- Wave sizing (paths in flight per dispatch wave: full frame × 1 sample to start)
  and queue capacities — build-time constants, revisited with telemetry.
- Workgroup size per stage: 64 to start (P4 showed low sensitivity across 64–256).
- Queue record layout (AoS vs chunked hybrid): experiment 002, on the winning
  decomposition; the record-layout utility must be able to emit both from one
  field description.

## Build plan (within milestone 1)

Order of authorship: CPU reference first (the first attempt everything else is checked
against), then the shared WGSL math library verified P1-style, then R0 (cheapest
plumbing — also the first end-to-end image), then R1, then R2; experiments 001/002;
then the default is locked and the seam ladder updated with the measured numbers.
Queue telemetry (per-stage counts, occupancy) is built with the queues, not after —
it is the observability commitment's first GPU-side installment.
