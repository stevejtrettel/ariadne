# src/reference — The CPU Reference Tracer

The standing companion of docs/design/00: a deliberately naive, scalar, f64
path tracer that is the **executable definition of the milestone-1 math** — not
a port of the GPU architecture. No queues, no wavefront mirroring, no
performance ambitions. If code here is not obviously correct on reading, it is
failing at its job. It is also the correctness oracle for every GPU variant
(experiment 001) and the f64 side of the replay bridge.

**Role and admission test** (design/06): this folder holds only the naive
_consumer_ — integrator, film, render driver, scene assembly. The mathematics
it consumes lives in the domain modules (`src/sampling`, `src/spectral`,
`src/propagator`, `src/geometry`, `src/materials`, `src/endpoints`). The
test for code living here: _when it disagrees with the engine, is the
presumption that the engine is wrong?_

## What it implements

Two occupants of path construction (design/09), over the milestone-1 scene
configurations:

- **`integrator.ts`** — unidirectional spectral path tracing with next event
  estimation and MIS (power heuristic, β = 2).
- **`light-tracer.ts`** — the pure t = 1 light tracer: light subpaths, every
  vertex connected to the camera through `PinholeCamera.connect` (the
  film-point inverse map + importance), no NEE, no MIS. Splats are uncounted
  `Film.deposit`s; each wave of W·H paths tallies +1 spp everywhere. Gated by
  the cornell-blocks equality check against the integrator (two estimators of
  one integral — measured ratio 1.0008 at 24²×128; tests/reference/
  light-tracer.test.ts): delta vertices cannot connect, so the mirror sphere
  and the view through the glass are expected-black, PT's caustic weakness
  mirrored.

The scene configurations:

- **Spectral Cornell box** (`buildCornellBox`): the measured data from
  `data/cornell-box/` — spectral wall reflectances, the measured light SPD
  (the light surface also reflects, flat 0.78, as the source states), and the
  measured, deliberately-imperfect geometry. Default configuration replaces
  the blocks with a diffuse sphere (short block's spot) and a mirror sphere
  (tall block's spot); `{ spheres: false }` gives the classic block
  configuration for comparison against published imagery. Assembly choices
  documented in `scene.ts`: the light drops 0.05 units below the coplanar
  ceiling; the mirror reflectance is a flat 0.9 (no measured datum exists).
- **Ball on plane** (`buildBallOnPlane`): the smoke-test config — open black
  sky, so the miss path actually runs.

## The invariants, visible in the code

- **Replay:** a path is a pure function of its `SampleKey`. Every stochastic
  decision is requested from the `SampleStream` by name; nothing run-varying
  exists anywhere in the tracer.
- **Propagator vocabulary:** connecting two vertices is
  `propagator.connect(a, b)` — set-valued, permitted to fail — and every
  area↔solid-angle conversion uses the connection's propagator-supplied
  Jacobian. Spawn origins come from `propagator.offsetOrigin`. The integrator
  never subtracts points where the math says connect (design/00's rule,
  enforced here since Phase 0 of the WGSL plan).
- **Densities carry measures:** the light sampler reports area measure; the
  conversions to solid angle happen visibly at the two MIS sites, through the
  propagator.
- **Deltas are categorical:** `BsdfSample` is a tagged union; `evaluate` on a
  delta material returns null; the pinhole camera is a delta endpoint
  (first-hit emission unweighted).
- **Throughput and pdf stay separate** through the whole loop.
- **Spectral estimator** (design/04): four sensor-frame wavelengths per path
  (hero + rotation), radiance per lane, divided by the wavelength-pdf sum
  through the distribution seam at film time.

## The path-record vocabulary and the light microscope (design/07 amendment)

The second occupant of the observer seam — light paths — and the schema both
families produce:

- **`path-data.ts`** — the Layer-2 record (design/07 amendment): `PathRecord`
  = a `SubpathRecord`-shaped walk (endpoint header, ordered `VertexRecord`s
  with their scatter comparands) plus a kind-tagged `ConnectionRecord[]`
  (`camera` splats today; `nee`/`emissive-hit` carried by the camera
  converter; `vertex-vertex`/`merge`/`manifold` are the named future kinds).
  World-space, failed connections recorded. `fromCameraTranscript` maps the
  camera transcript in losslessly (the PT pipeline is untouched);
  `geometryView` is the pure world-space export (polyline + connection
  segments) — the seed of the physical path renderer.
- **`light-transcript.ts`** — the `LightPathObserver` hooks + builder,
  threaded through `traceLightPath` under the standing rules (every argument
  already computed; an absent observer is arithmetically invisible — the LT
  twin gate proves it). `transcribeLightSlot` and `findSplattingSlots` (the
  bin-fork targeting aid) live in `render.ts`.
- **`compare-light-records.ts`** — the light fork protocol: **walk forks**
  (intersection / event / roulette) stop comparison; **connection
  anomalies** (bin fork, visibility/validity flip) are recorded and
  comparison continues, because a splat is a side-effect of the walk, not
  its future. Shares `ulpDiff32`/`Reporter`/scales with the camera
  comparator; unifying the two is the accretion audit's question.

## The path microscope's CPU side (design/07)

Two additions ride the reference without disturbing it (hash-gated
bit-identity):

- **`transcript.ts`** — the `PathTranscript` type (the biography of one path:
  hits, densities _with their measures_, delta comparands, roulette, terminal
  cause) and the `PathObserver` hooks threaded through `tracePath` /
  `renderSample`. Every recorded value is one the integrator computed anyway;
  an absent observer changes nothing. `transcribeSample` produces a
  transcript through the real per-sample contract; the `RecordingProvider`
  axis transcript rides along. The engine's GPU trace decodes into the same
  type — this file is the bridge's shared vocabulary.
- **`compare-transcripts.ts`** — the fork protocol (design/06 part 2):
  structural comparands in decision order until the first fork, then the
  forking comparand with both sides' values and f32 ulp gap; pre-fork field
  diffs at the measured parity scales. Machine-blind by construction.

## Conventions

Russian roulette starts at bounce 3, survival = clamp(max lane of throughput,
0.05, 0.95). Visibility testing (`occluded`) is Euclidean-inline traversal
machinery for now — it joins the propagator contract together with segment
tracing when decision-space question 5 is taken up. Images: XYZ → linear sRGB
(no chromatic adaptation; the tungsten-warm light is allowed to look warm)
with exposure as an explicit free parameter, since the measured SPD's units
are arbitrary.
