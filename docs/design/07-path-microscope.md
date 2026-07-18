# 07 — The Path Microscope: single-path replay and the fork protocol

**Status:** Accepted, implemented (2026-07-17 — planned and built same day;
this document was the handoff). The acceptance below is met: hashes
unchanged, suites green, both named targets dissected (experiment 007 — both
predictions wrong, one shared mechanism found: the ORIGIN_EPSILON comparand),
design/06 part 2 written from the implemented protocol. Completed milestone
1's "single-path replay" checklist item; the top-down architecture document
is the milestone's remaining act. The two dissection targets were: R2's dark
pixel — (41,66) at 96²/8spp/depth 8, cornell, R2-vs-R0 (experiment 001) —
and the glass firefly — cornell-glass, 96²/32spp, CPU-vs-R1, the max-rel≈29
pixel (experiment 006), located at (42,70).

## What it is

The observability commitment's core instrument (docs/overview/01: "the
renderer can explain itself"): given a path identity (pixel, sampleIndex,
seed), reproduce the path on both sides of the bridge and display every
decision — vertices, event kinds, densities _with their measures_,
throughput evolution, contributions with MIS weights, roulette outcomes —
and, when the sides disagree, name the exact comparand that forked.

## The plan (settled in the planning conversation)

1. **CPU transcript** (`src/reference`): `tracePath` gains an optional
   `PathObserver` callback — undefined by default, zero arithmetic change
   (gate: default-scene hashes unchanged). Per-bounce entries: hit (prim, t,
   position, normal, secondTriangle), event kind (continuous | delta, lobe),
   wo/wi, BSDF pdf (solid angle), light pdf (area, and the propagator-
   converted solid-angle value), throughput after the bounce, emissive and
   NEE contributions with their MIS weights, roulette (q, u, survived).
   Sample-level: wavelengths, pdf sum. The `RecordingProvider` transcript
   (raw axis → value) rides alongside — the two views of one path.
2. **GPU dump** (`src/engine`): debug uniform (pixel, sampleIndex, enabled —
   spare uniform space exists; grow the buffer if not) + a trace storage
   buffer (fixed max_depth entries × a per-bounce struct mirroring the CPU
   entry, f32). One implementation in `wavefront-shade.wgsl` covers R1/R2;
   `r0-megakernel.wgsl` adds its own writes. Host `readTrace()` on all
   renderer classes. Off by default; zero cost when disabled (guarded
   writes).
3. **The fork protocol** (design/06 part 2, to be written into that doc and
   flipped Accepted when implemented): compare bounce-by-bounce until the
   **first structural divergence** — different primitive, different
   event/lobe choice, different survival — then stop field-diffing and
   report the forking comparand with both sides' values and the ulp gap:
   lobe forks (u_lobe vs F_cpu/F_gpu), intersection forks (competing t
   values or hit/miss), roulette forks (u vs q). Pre-fork field diffs
   reported at the measured scales of experiments 004/005 (positions ~1e-5
   flagged, pdfs ~1e-6).
4. **UI** (`src/reference-app`): click a pixel on the twins page → per-bounce
   side-by-side table, fork highlighted; a "worst pixel" button (argmax
   disagreement, then scan its samples for the forking sampleIndex — the
   film stores only sums, so per-sample fork-finding re-traces each sample,
   cheap for one pixel). Headless: `?microscope=<px>,<py>,<sample>` (and a
   scan mode) printing transcript JSON between sentinels.
5. **Experiment 007** — predictions to register before dissecting:
   - R2 dark pixel: forks at an _intersection_ comparand — per-module
     FMA/fast-math scheduling flips a silhouette-grazing hit (all samples
     consistently, since the pixel's rays share near-marginal geometry);
     mechanism note from 001.
   - Glass firefly: forks at a _lobe_ comparand — u_lobe within ~1e-7 of F
     at some glass bounce, CPU and GPU F straddling it; the GPU branch
     enters a caustic chain.
   - Both dissections recorded with the actual comparand values; if either
     prediction is wrong, that is the more valuable outcome (the standing
     audit rule).

## Boundaries

CPU transcript and comparison logic live in `reference/` (the explain-itself
oracle role); the dump plumbing is `engine/` (machine-shaped); the UI is the
twins page. No new dependencies; no changes to records, queues, or the
estimator. The f32-emulated CPU trace (design/06's named third mode) stays
unbuilt — reconsider only if a fork's mechanism resists explanation with the
two-sided transcript alone.

## Acceptance

Default-scene hashes unchanged; all suites green; both named targets
dissected with mechanisms recorded in experiment 007; design/06 part 2
written from the implemented protocol and flipped Accepted; milestone 1's
checklist thereby complete (the top-down architecture document is the next
and final milestone-1 act).
