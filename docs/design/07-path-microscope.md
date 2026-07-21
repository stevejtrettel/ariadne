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
first attempt role); the dump plumbing is `engine/` (machine-shaped); the UI is the
twins page. No new dependencies; no changes to records, queues, or the
estimator. The f32-emulated CPU trace (design/06's named third mode) stays
unbuilt — reconsider only if a fork's mechanism resists explanation with the
two-sided transcript alone.

## The second occupant: light paths, and the path-record vocabulary

**Status of this amendment:** Accepted (2026-07-18, planning conversation —
the owner's reframe governs it: the goal is _recording path data
correctly_; inspection is one consumer among many, and the data will later
be explored in ways not yet built — including exporting paths to render
them physically in space). Drafted against the future occupants by name:
BDPT, photon mapping/VCM, manifold NEE, Metropolis.

### The factorization (why the schema is subpath + connection)

Veach's decomposition is not only how the estimators factor — it is how
observability factors. Every algorithm on the roadmap is subpaths plus
connections:

| algorithm    | subpaths                        | connections                                                                                    |
| ------------ | ------------------------------- | ---------------------------------------------------------------------------------------------- |
| PT + NEE     | one camera walk                 | NEE (s = 1); the emissive hit is s = 0                                                         |
| light tracer | one light walk                  | every vertex → camera (t = 1)                                                                  |
| BDPT         | camera walk + light walk        | the (s,t) matrix, MIS over all                                                                 |
| photon / VCM | many light walks + camera walks | gather/merge — a new connection _kind_                                                         |
| manifold NEE | as PT                           | a connection with internal structure (solver trail)                                            |
| PSSMLT       | the base tracer's               | unchanged; new is chain-level: (current, proposed, acceptance) over the design/01 Overlay seam |

Prior art earned its place (docs/references/path-data.md): OpenPGL records
raw per-segment data during the walk and _derives_ its training samples by
post-processing — record first, views second, shipped and industrial. The
ReSTIR path-reuse literature names the storage duality we build on:
"random replay" (store the RNG seed; the path is a pure function of it)
versus "reconnection" (store explicit vertex data).

### The three layers

1. **Identity (intensional).** `PathIdentity` = family tag + SampleKey.
   Because of the replay invariant, this is a _complete lossless
   representation of the whole path_ — ReSTIR's cheapest storage form,
   universally valid here. Every exported dataset is a cache, never a
   source of truth; anything is re-derivable at any fidelity.
2. **The record (extensional)** — `src/reference/path-data.ts`, versioned:
   `SubpathRecord` (one shape for both families — endpoint header, λs +
   pdf sum, ordered vertex records: hit, scatter event with its decision
   comparands, roulette, throughput-after, terminal) plus
   `ConnectionRecord[]` (kind-tagged union: `emissive-hit` | `nee` |
   `camera`; future kinds extend the union). Everything world-space;
   **failed connections are recorded, not dropped** (an occluded shadow
   ray is data). The camera-connection record carries the _continuous_
   film coordinates — the binning comparand — so `CameraConnection` (both
   twins) grows `filmX`/`filmY`. JSON now; binary/columnar has a named
   trigger (volume).
3. **Views (derived, never stored):** the comparand stream in
   primary-sample-space order (decision order _is_ axis order — BDPT's
   ordering falls out of the sample-space block structure); the geometry
   view (subpath polyline + connection segments — the physical-export
   shape); the image view (splat lists). Photon-map and guiding-style
   sample views arrive with their algorithms.

### Decisions

1. **Camera machinery untouched.** `PathTranscript`, its comparator, and
   the GPU camera trace layout stay byte-for-byte as they are (the PT
   hash gates are the proof); a lossless _converter_ maps camera
   transcripts into the schema so every new consumer speaks one
   vocabulary. Native migration is an accretion-audit question, not this
   build's.
2. **Light producers.** CPU: `traceLightPath` gains observer hooks under
   the standing rules (every argument already computed; absent observer
   changes nothing — gate: light suites and the LT twin bridge
   unchanged). GPU: a _light_ trace layout beside the camera one (own
   header + per-vertex lane table including the full connection record),
   written guarded by the light kernels, decoded into the same schema.
3. **The fork protocol on light paths distinguishes walk forks from
   output forks.** Connections are side-effects of the walk: a splat that
   bins into a different pixel on the two sides does not change the
   walk's future. Walk forks (intersection / lobe / survival / roulette)
   terminate comparison as before; **connection anomalies** (bin fork,
   visibility flip) are recorded with their comparands — for a bin fork,
   both sides' continuous film coordinates and the distance to the pixel
   boundary — and comparison continues. Full occupant-blind unification
   of the two comparators is deferred to the accretion audit.
4. **Access is slot-targeted; exploration is deferred.** Transcribe by
   slot identity (well-defined by design/09 decision 2). One targeting
   aid: `find` — replay a wave on the CPU and list the slots whose splats
   land in a target pixel's neighborhood, sorted by bin-boundary
   proximity (exactly the bin-fork hunting order). Click-to-explore from
   the image, splat overlays, and the physical path renderer consume the
   schema later; the named trigger is the first real exploration need
   after the architecture document.

### Acceptance

All suites green with camera transcripts and trace layout provably
unchanged; a cornell-blocks slot transcribed on both sides with a clean
fork-protocol run; **one actual bin fork from experiment 009 part C
dissected** — comparands recorded, upgrading that finding from attributed
to observed; the geometry view demonstrated as exportable JSON.

**Met 2026-07-18 (experiment 009 part E).** Camera side byte-identical (the
light twin bridge unchanged to 18 digits; all suites + endpoints parity
green, `camera_connect` tolerance measured-loosened to 1e-4 for the
continuous film coordinates the floor used to hide). A cornell-blocks slot
transcribes clean on both sides (walk fork none, zero anomalies). The bin
fork is **observed**: slot (89,54) wave 15 vertex 0 — CPU f64
film_x 77.99999845942266 floors to pixel 77, GPU f32 film_x 78.0 floors to
pixel 78 (ulpGap 0; the disagreement is the floor, not the value), the
splat's energy moving to (78,48), the bridge's worst pixel. The geometry
view exports (light record → world-space polyline + connection segments).
Built: `reference/path-data.ts` (the schema), `light-transcript.ts` +
observer hooks, `compare-light-records.ts`, `engine/light-trace{,-layout}`,
`LightMicroscope` + `?lightscope`/`?lightfind`/`?lightdissect`. Exploration
UI deferred (decision 4); occupant-blind fork-protocol unification deferred
to the accretion audit (decision 3).

## Acceptance

Default-scene hashes unchanged; all suites green; both named targets
dissected with mechanisms recorded in experiment 007; design/06 part 2
written from the implemented protocol and flipped Accepted; milestone 1's
checklist thereby complete (the top-down architecture document is the next
and final milestone-1 act).
