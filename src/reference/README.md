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

Unidirectional spectral path tracing with next event estimation and MIS
(power heuristic, β = 2), over the milestone-1 scene configurations:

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

## Conventions

Russian roulette starts at bounce 3, survival = clamp(max lane of throughput,
0.05, 0.95). Visibility testing (`occluded`) is Euclidean-inline traversal
machinery for now — it joins the propagator contract together with segment
tracing when decision-space question 5 is taken up. Images: XYZ → linear sRGB
(no chromatic adaptation; the tungsten-warm light is allowed to look warm)
with exposure as an explicit free parameter, since the measured SPD's units
are arbitrary.
