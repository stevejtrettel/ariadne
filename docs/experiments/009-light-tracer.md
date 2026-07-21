# 009 — The light tracer's acceptance: equality gate, P7, twin gate, complementarity

**Date / device:** 2026-07-18. CPU gates: Node 25 (f64 reference). GPU probe:
Apple silicon (`apple metal-3`), Chrome 150.0.7871.125 (new headless), macOS;
features included `subgroups` and `timestamp-query` (quantized — wall-clock
aggregate-K was the instrument, per the design/02 rules).
**Code:** `tests/reference/light-tracer.test.ts` (equality gate),
`src/probes/p7-film-splat/` (P7). Design/09 is the governing doc.
**Feeds:** design/09 decision 3 (the GPU film idiom — chosen below), decision
6 (the engine light-wavefront build), and the milestone-1 architecture
document's film-ownership section.

This entry covers all four acceptance items: the **cornell-blocks equality
gate** (item 1, part A), **P7** (item 4, part B), the **twin gate** (item 2,
part C — appended 2026-07-18 after the engine occupant landed), and the
**complementarity demonstration** (item 3, part D).

## Part A — the equality gate

### Question

Do the reference light tracer and the reference path tracer — two estimators
of the same integral on the all-diffuse cornell-blocks scene — agree in the
mean?

### Prediction (registered in the test before running)

meanY ratio within 5% at 12²×64 spp (≙ 64 waves), depth 16, independent
seeds — combined Monte Carlo error, LT-dominated.

### Results

| budget    | PT meanY | LT meanY | ratio       |
| --------- | -------- | -------- | ----------- |
| 12² × 64  | 14.5988  | 14.2219  | **0.97419** |
| 24² × 128 | 14.2039  | 14.2147  | **1.00076** |

### Findings

- _(real-workload)_ **The A_film derivation is validated empirically**: 0.08%
  agreement at the larger budget. Under the draft's A_j constant the ratio
  would have been W·H (= 144 at 12²) — the review's normalization fix is
  confirmed by measurement, not just by the Mitsuba cross-check.
- The registered 5% bound held on the first run; no tuning happened.

## Part B — P7, the film-splat idiom

### Question

Which accumulation idiom should the GPU light tracer's contended film use —
CAS-loop f32, fixed-point u32 (± subgroup pre-aggregation) — measured for
throughput under realistic contention, correctness, and determinism?

### Prediction (registered in design/09 before any run)

Correctness failures are out. Among survivors within ~15% of the fastest at
realistic contention, deterministic beats fast: CAS wins only by a
substantial margin and only if fixed-point quantization measurably threatens
the twin gate. Registered prediction: at wave scale (~10⁶ splats; P4/P5
price 2²⁰-item passes at 1–7 ms) no candidate dominates frame time, and
determinism decides for fixed point.

### Method

One splat stream per workload, accumulated into a 256×256×3 film by each
candidate; candidates differ in nothing but the accumulate. Streams:
pcg4d-generated (CPU-regenerable) uniform and hotspot(p) — fraction p of 2²⁰
splats into one pixel, values U[0,1) — plus the **replayed stream**: 280,479
real splats recorded from one wave of the CPU reference light tracer on
cornell-glass at 256² (seed 9007, depth 16), converted through the identical
wavelength-pdf + CIE path the renderer uses. First attempt: f64 accumulation of the
same stream. Determinism: bytewise diff of two identical runs from zero.
Throughput: K waves per submission (K = 16, or 4 for p ≥ 0.5), median of 5
after 2 warmups; the fixed candidates' per-wave resolve pass is priced in.
`unsafe` (plain read-add-store, PT's owned-pixel write) rides along as the
baseline that prices the pattern minus atomicity and measures the race.

A process note for the record: the subgroup module's first run failed shader
compilation (missing `enable subgroups`), every dispatch no-op'd, and the
readback surfaced stale garbage — which the first attempt FAILed loudly, exactly
the poison-lesson posture experiments 000/design-02 installed. Fixed and
re-run; `fixed-sg`'s results below are from the valid module.

### Results

Throughput, µs per wave (2²⁰ splats synthetic; 280k replayed):

| workload     | unsafe | cas-f32             | fixed-u32 | fixed-sg |
| ------------ | ------ | ------------------- | --------- | -------- |
| uniform      | 769    | 1,756               | 1,181     | 1,300    |
| hotspot 1%   | 850    | 4,537               | 1,325     | 1,288    |
| hotspot 10%  | 725    | **171,444**         | 1,356     | 1,331    |
| hotspot 50%  | 475    | **>1.5e6, skipped** | 2,550     | 1,650    |
| hotspot 100% | 150    | **>1.5e6, skipped** | 4,725     | **275**  |
| **replayed** | 213    | 650                 | **362**   | 362      |

Correctness (vs f64 first attempt) and determinism:

| candidate      | meanRel (synthetic)                                  | meanRel (replayed) | deterministic                             |
| -------------- | ---------------------------------------------------- | ------------------ | ----------------------------------------- |
| unsafe         | loses 19–57% of total mass; 100% at the pure hotspot | loses 49.5%        | NO                                        |
| cas-f32        | ~5e-8 (6e-6 at hotspot 100%)                         | 2.7e-8             | **NO — every workload, uniform included** |
| fixed-u32 @2¹² | ~3e-5                                                | 8.1e-3             | **yes — bit-equal, every workload**       |
| fixed-sg @2¹²  | identical to fixed-u32, to the bit                   | identical          | yes                                       |

Quantum-scale sweep, fixed-u32 (headroom = u32 capacity / hottest channel's
quanta per wave; the per-wave resolve makes one wave the whole exposure):

| stream       | scale   | meanRel  | maxRel | headroom               |
| ------------ | ------- | -------- | ------ | ---------------------- |
| replayed     | 2¹²     | 8.1e-3   | 1.0    | 605×                   |
| replayed     | 2¹⁶     | 2.5e-3   | 1.0    | 37.8×                  |
| replayed     | 2²⁰     | 7.3e-4   | 1.0    | 2.36×                  |
| replayed     | 2²⁴     | 6.9e-3   | 1.0    | **0.15× — overflowed** |
| hotspot 100% | 2¹²     | 2.4e-7   | 2.9e-7 | 2.0×                   |
| hotspot 100% | 2¹⁶–2²⁴ | 0.92–1.0 | ~1.0   | **overflowed**         |

### Findings

1. _(real-workload)_ **The race is real, not theoretical.** Plain
   read-add-store loses 19.6% of total light on the _uniform_ stream (2²⁰
   splats over 65k pixels ≈ 16 concurrent splats/pixel) and 49.5% on the
   real stream. PT's owned-pixel invariant is load-bearing; any LT film
   write must be atomic, full stop.
2. _(synthetic, cliff confirmed on this device)_ **CAS collapses under
   contention**: 2.6× tax at 1% hotspot, **126×** at 10%, unusable (>1.5
   s/wave) at 50%+ — the retry snowball in the flesh. On the real stream it
   survives (650 µs): one wave of cornell-glass contention is mild. The
   cliff is a robustness liability, not today's bottleneck.
3. _(real-workload)_ **Fixed-point wins outright, not on tiebreak**: fastest
   at realistic contention (362 µs, 1.8× ahead of CAS), essentially flat
   across the whole contention sweep (1.2–4.7 ms worst case), and
   bit-reproducible in every cell — while CAS is nondeterministic even on
   the uniform stream. The registered rule never needed its
   determinism-beats-fast clause.
4. _(real-workload)_ **The u32 dynamic range is the honest cost.** The real
   stream spans ~10 decades (hottest channel 1.7e3; faintest splats below
   1e-7), so no single scale drives maxRel below 1.0 — some channels' whole
   mass sits under one quantum — though meanRel reaches 7.3e-4 at 2²⁰ with
   only 2.36× headroom. **2¹⁶ is the balanced default** (meanRel 2.5e-3,
   headroom 38×). Two reframings matter for the gates: (a) integer
   accumulation means the twin gate can quantize CPU splats identically and
   demand **exact** film equality — quantization becomes specification
   (design/06's f32-specified pattern extended), not error; (b) per-wave
   quantization error decorrelates across waves (different splat values
   each wave), so the rendered image's error averages down with spp. Named
   options if the window ever pinches: stochastic rounding (unbiased by
   construction), per-channel scale, hybrid CAS for sub-quantum splats.
5. _(synthetic)_ **Subgroup pre-aggregation works and is not needed.**
   Bit-identical results to plain fixed (integer order-independence
   validated the kernel by itself), identical cost at realistic contention,
   17× relief at the single-pixel pathology (275 vs 4,725 µs).
   Default-deferred; trigger: a real stream whose film write exceeds ~20%
   of wave time.
6. _(synthetic)_ The atomic tax at uniform is 1.54× over unsafe — cheap
   insurance for not losing a fifth of the light.

### Prediction audit

Half right, wrong in an instructive direction. "No candidate dominates frame
time at realistic contention" — TRUE (all ≤1.8 ms). "Determinism decides for
fixed point" — determinism was confirmed measured (bit-equal everywhere) but
was never needed as the tiebreaker: fixed-point won throughput outright at
realistic contention. What the prediction underestimated was CAS's failure
mode: not a slowdown but a 126×-to-unusable cliff. The hotspot framing
("contention peaks where LT earns its living") was directionally right and
quantitatively tame.

### Verdict (per the registered rule)

**Fixed-point u32 `atomicAdd` with per-wave resolve is the engine light
tracer's film idiom.** Default quantum scale 2¹⁶, revisited against the twin
gate during the engine build. CAS-f32: default-deferred (reopen only if a
workload needs sub-quantum fidelity with provably mild contention).
Subgroup pre-aggregation: default-deferred with the trigger in finding 5.
Raster blending: never reached — remains a named fallback. The probe stays
in the tree until the engine occupant's film is built against these numbers.

## Part C — the twin gate (the engine occupant)

**Code:** `src/engine/light-wavefront.{ts,wgsl}` (R1-shape light wavefront:
emission raygen → fused bounce → per-wave splat resolve; fixed-point film at
scale 2¹⁶ per part B), `camera_connect` twin in `endpoints.wgsl`,
twins-page light mode (`reference.html?compare=…&engine=light`).

### Prediction (registered in design/09 acceptance item 2)

Same-seed CPU LT vs GPU LT agreement at the post-design/08 scale (~1e-6
mean rel); zero dark/hot anomalies not attributable to registered strategy
asymmetries.

### Results

Parity first: the new `camera_connect` twin PASSes at maxRel 5.5e-7 over
804 cases (roundtrips at varied depths, two cameras, invalid points; film
points filtered off pixel-bin boundaries — the new threshold class, named
in advance). All pre-existing parity suites unchanged and green.

Same-seed bridges (CPU f64 LT vs GPU f32 LT, identical SampleKeys):

| scene          | budget    | meanYRatio | meanPixelRel | maxPixelRel | darkFraction | GPU bit-reproducible |
| -------------- | --------- | ---------- | ------------ | ----------- | ------------ | -------------------- |
| ball           | 96² × 8   | 1 − 5.1e-8 | **2.0e-7**   | 3.1e-5      | 0            | **yes**              |
| cornell-blocks | 128² × 16 | 1 − 7.7e-8 | **2.4e-5**   | 0.039       | 0            | **yes**              |
| cornell-glass  | 192² × 24 | 1 − 6.9e-6 | **1.8e-4**   | 0.31        | 0            | **yes**              |

**Attribution measurement** (run before interpreting): the fixed-point
quantization floor, isolated on the CPU by rendering cornell-blocks twice —
plain f64 deposits vs per-splat 2⁻¹⁶ rounding — is **meanPixelRel 3.6e-7**
at the same budget/metric. Quantization is NOT what separates 2.4e-5 from
PT's ~1e-6-class bridge.

### Findings

1. _(real-workload)_ **The GPU light tracer is bit-reproducible end to
   end** — every scene, every budget, film bytes identical across full
   re-runs from a fresh renderer. Part B's per-kernel determinism finding
   holds at system level; the fixed-point idiom bought exactly what it
   promised.
2. _(real-workload)_ **Global mass is conserved to ~1e-7** (meanYRatio;
   1−7e-6 on glass at modest wave count): no systematic arithmetic error
   on either side of the bridge.
3. _(real-workload)_ **The bridge's per-pixel residual is fork-class, and
   splat-density-dependent**: 2e-7 on the sparse open-sky scene, 2.4e-5 on
   the closed box, 1.8e-4 with the dielectric. With quantization measured
   at 3.6e-7 and mass conserved, the residual is dominated by the **new
   pixel-bin fork class** — a splat whose film point lies within f32 noise
   of a pixel boundary bins into adjacent pixels on the two sides (mass
   moves between neighbors, never lost — which is exactly the
   meanYRatio ≈ 1 signature) — plus, on glass, the familiar lobe-fork
   subpath re-randomization. All isolated pixels; darkFraction 0
   everywhere.

### Prediction audit

The "~1e-6 mean rel" number was **missed on the box scenes** (2.4e-5 /
1.8e-4): the registered scale was carried over from the PT bridge without
pricing the strategy's new fork class. The class itself _was_ named in
advance (the `camera_connect` binning note; the parity grid filters it),
but its image-level magnitude was not predicted — the honest miss. The
"zero unattributable anomalies" clause **held**: every residual attributes
to a named class, and the sparse-scene bridge (2e-7) confirms there is
nothing systematic underneath. Dissecting an individual bin fork would need
the light-path microscope — the named deferral stands, with this as its
trigger evidence if anyone ever needs it closed.

## Part D — complementarity (qualitative, per design/09)

cornell-glass at 192², 24 waves ≙ 24 spp, same seed, both engines:

- **Light tracer**: the caustic pools under the glass sphere are crisply
  resolved at 24 waves; diffuse transport smooth; **both spheres black** —
  the registered t = 1 asymmetry (a delta vertex cannot connect), not a
  bug.
- **Path tracer**: the spheres render (refraction, mirror reflections) but
  the image is strewn with caustic fireflies — experiment 006's documented
  weakness at the same budget.

Mirror-image strengths on the same integral: the complementarity design/09
promised, demonstrated. (PT's own bridge on this scene, incidentally:
meanPixelRel 7.3e-6 — the post-008 scale holding on the current code.)

## Part E — the bin fork, observed (the light microscope)

**Date / device:** 2026-07-18, same Apple metal-3 / Chrome 150 rig.
**Code:** `src/reference/path-data.ts` (the Layer-2 path-record schema),
`light-transcript.ts` + light observer hooks in `light-tracer.ts`,
`compare-light-records.ts` (walk forks vs connection anomalies),
`engine/light-trace{,-layout}.{ts,wgsl}` (the GPU light trace), the
`LightMicroscope` + `?lightscope`/`?lightfind`/`?lightdissect` headless
drivers. Design/07's path-record-vocabulary amendment governs it.

Part C attributed the box-scene bridge residual to a pixel-bin fork class
"by inference" and named its dissection the light microscope's first target.
This part builds the microscope (the amendment's second occupant of the
observer seam) and closes that target.

### Prediction (registered before the dissection)

The worst bridge pixel's disagreement is a bin fork: some slot's camera
splat has a continuous film coordinate within f32 rounding of an integer
pixel boundary, and CPU f64 vs GPU f32 floor it to adjacent pixels. Expected
at a film coordinate whose f64 value sits just below an integer while its
f32 rounding lands on it.

### Method

`?lightdissect=78,48` on cornell-blocks (128², the part-C worst pixel):
gather every slot splatting within radius 2 of (78,48) across all 16 waves
(`findSplattingSlots`, sorted by distance to the nearest pixel boundary),
GPU-trace the 60 boundary-tightest, and run the light fork protocol on each.
Camera-side gate first: the light twin bridge re-run with the trace kernels
present is **byte-identical** to part C (maxPixelRel 0.038970340959452815 to
18 digits, gpuDeterministic true) — the guarded trace writes changed no
splat arithmetic, and all pre-existing suites plus the endpoints parity
(`camera_connect` now including the continuous `film_x`/`film_y` lanes; PASS
at maxRel 2.8e-5, tolerance measured-loosened to 1e-4 for the sub-pixel
raster divergence the floor used to hide) stay green.

### Results

1088 candidate splats scanned; the boundary-tightest that GPU-traced was the
fork. **One bin fork observed:**

| field                | value                                          |
| -------------------- | ---------------------------------------------- |
| slot / wave / vertex | (89, 54) / wave 15 / vertex 0 (first bounce)   |
| CPU (f64) film_x     | **77.99999845942266** → floor → pixel **77**   |
| GPU (f32) film_x     | **78.0** → floor → pixel **78**                |
| film_y (both)        | ≈ 48.095 → pixel 48 (agree)                    |
| ulpGap(film_x)       | **0** — the f64 value's f32 rounding _is_ 78.0 |
| both deposited       | yes → energy moves (77,48) → **(78,48)**       |

### Findings

1. _(real-workload)_ **The part-C bin-fork class is observed, not
   inferred.** The mechanism is exactly as predicted: the CPU's f64 raster
   projection yields film_x = 77.99999845942266 (a hair below 78, floors to
   77); the identical computation in f32 rounds to 78.0 (floors to 78). The
   splat deposits into pixel (77,48) on the CPU and **(78,48)** — the
   bridge's worst pixel — on the GPU. `ulpGap = 0` sharpens the mechanism:
   the two sides do not disagree on the film point's f32 _value_; they
   disagree on `floor(f64)` vs `floor(f32-rounding-of-that-f64)` straddling
   the integer. Energy moves between neighbors, never lost — precisely the
   `meanYRatio ≈ 1` signature part C reasoned from.
2. _(method)_ **The targeting aid works.** `find`/`dissectPixel` sort
   candidates by pixel-boundary proximity; the forking slot was the
   tightest of 1088 (boundaryDist 1.5e-6), first in the list. Discovered
   output vs owned identity — the light path's pixel is found by inverse
   query, not owned — is the asymmetry the amendment flagged, and the aid is
   its concrete consequence.
3. _(architecture)_ The path-record vocabulary (subpath + kind-tagged
   connection, world-space, failed connections recorded) now has two
   occupants: the camera transcript maps in losslessly via
   `fromCameraTranscript`, the light record is produced natively. The
   `geometryView` export is demonstrated (a light record → world-space
   polyline + connection segments, 1.7 KB JSON; the emission point on the
   ceiling, segment 0 running to the pinhole) — the seed of the physical
   path renderer.

### Prediction audit

Right, and precisely so — the fork is a film-coordinate straddle with the
f64 value just below the integer and the f32 rounding on it, the exact shape
predicted. The one detail the prediction did not anticipate: `ulpGap = 0`
(the disagreement is entirely in the floor, not the f32 value) — sharper
than "CPU and GPU film points straddle the boundary," and only visible
because the microscope records the continuous coordinate, not just the
floored pixel.

## Verdict

All four design/09 acceptance items are met, and design/07's path-record
amendment is met on top: the light microscope is the observer seam's second
occupant, the bin-fork class is observed with its comparands, and the
path-data schema is the shared vocabulary the fork protocol, the image, and
the future physical-path exporter all read. Second-occupant moment reached
on two seams at once (path construction, and observation): the accretion
audit next, then the architecture document.

## Follow-ups

- The **accretion audit** (design/00's second-occupant rule): the
  BSDF-extension branches now exist in four deliberate copies (integrator /
  light-tracer on the CPU, wavefront-shade / light-wavefront on the GPU),
  and the fork protocol in two (camera / light) — pending exactly this
  audit, which the path-record vocabulary was built to inform.
- Re-run the P7 replayed-stream row if scenes ever concentrate caustics
  harder than cornell-glass (sun-through-lens class); that is the subgroup
  variant's trigger scenario.
- Exploration is deferred (design/07 amendment decision 4): click-to-explore
  from the image, splat overlays, and the physical path renderer consume the
  schema when the first real exploration need arrives after the architecture
  document.
