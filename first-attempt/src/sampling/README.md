# src/sampling — The Randomness System

The foundation of Ariadne's replayable-sampling invariant: every stochastic decision
in the renderer is a pure function of an explicit coordinate, computed by the code in
this folder. Decision doc: `docs/design/01-sample-coordinates.md`. Sources:
`docs/references/sampling.md`.

## The mathematics

A Monte Carlo path tracer is an integrator over **primary sample space**: the unit
cube $[0,1]^\infty$, one axis per stochastic decision. A point $u$ in the cube
determines a path deterministically — the sampling routines (BSDF sampling, light
selection, roulette) are just a measurable map from the cube to path space, and the
rendering equation's path integral pulls back to an integral over the cube. The
sampler's whole job is to place points in the cube; everything downstream is a
deterministic transformation.

Two consequences drive the design:

- **Replay.** If the value at every axis is computable from (sample identity, axis)
  alone — random access, no sequential state — then any path can be re-traced exactly
  from its identity, on CPU or GPU, in whole or one decision at a time.
- **Metropolis.** PSSMLT (Kelemen et al. 2002) runs a Markov chain directly in this
  cube: mutate $u$, re-trace, accept/reject. It needs axes to keep their _meaning_
  across paths, and it needs to substitute stored coordinates for generated ones.
  Both are structural properties of this module, bought now at near-zero cost.

## Addressing (`dimensions.ts`)

The axis index of a decision is a pure function of _what the decision is_, never of
path history:

```
axis = slot                                  (per-sample "base block" decisions)
axis = BASE_SIZE + bounce·BOUNCE_STRIDE + slot   (per-bounce decisions)
```

Slots are named (`BaseSlot`, `BounceSlot`); `BOUNCE_STRIDE = 16` leaves headroom so
adding a decision never renumbers existing axes. The base block is the **endpoint
block** (design/09): its axes sample a path's _originating endpoint_, so light paths
read the film/lens axes under emission aliases (`EndpointSlot`:
`EmissionPosU = FilmX`, …; `SampleStream.emissionPosition()` /
`.emissionDirection()`) — a second reading of the same axes, nothing renumbered. History-independence is the point:
a path that hit glass and a path that hit diffuse read their bounce-3 roulette from
the _same axis_, which is what keeps replay addressable, low-discrepancy backends
stratified, and Metropolis mutations meaningful. (Prior art: pbrt-v4's wavefront GPU
integrator recomputes `dimension = 6 + 7·depth`; Cycles names slots in an enum with a
stride of 16. We follow Cycles in exposing the names.)

## Generation (`pcg4d.ts`)

The value at an axis is a stateless hash:

```
value(key, axis) = topBits24(pcg4d(pixelX, pixelY, sampleIndex, axis ⊕ mix(seed)).x) · 2⁻²⁴
```

`pcg4d` is from Jarzynski & Olano, "Hash Functions for GPU Rendering" (JCGT 2020) —
their quality-end recommendation for multidimensional input. The TypeScript uses
exact u32 arithmetic (`Math.imul`, `>>> 0`) so the WGSL mirror (arriving with
milestone 0) is bit-identical.

**The 24-bit convention:** only the hash's top 24 bits become the value, so every
value is exactly representable in f32. CPU (computing in f64) and GPU (f32) therefore
see _bit-identical_ randomness — a stochastic decision can never branch differently
across sides because of the random value itself. f32 sampling has 24-bit resolution
anyway; nothing is lost.

The hash backend has no dimension limit and no stratification. A low-discrepancy
backend (Owen-scrambled Sobol per Burley 2020) can later replace it behind the same
`SampleProvider` interface — the addressing scheme was chosen so its
small-stratified-groups-plus-padding structure drops in cleanly.

## Providers and streams (`provider.ts`, `stream.ts`)

`SampleProvider` is the seam between value sources and consumers:

- `HashProvider` — the generator above; normal rendering.
- `OverlayProvider` — stored values at chosen axes, fallback elsewhere. This is the
  PSSMLT seam (a mutated coordinate vector over a lazy generator) and the debugging
  seam (force a path down a chosen branch).
- `RecordingProvider` — wraps any provider, records every (axis, value) consumed.
  This transcript is what the path microscope displays.

`SampleStream` is what renderer code actually holds: decisions requested by name
(`bsdfDirection(bounce)`, `roulette(bounce)`), translated to axes in exactly one
place. Call sites never do axis arithmetic.

## Invariant, restated as a contract

Nothing run-varying — wall time, frame count, resolution, buffer addresses — may ever
influence a sample value. The `SampleKey` type is the complete list of what may:
pixel, sample index, seed. Violating this silently breaks replay, correlated
comparison, and every estimator built on them; treat any proposed exception as a
design decision requiring a document, not a convenience.
