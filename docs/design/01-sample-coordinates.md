# 01 — Sample Coordinates: the randomness system

**Status:** Accepted (owner approval 2026-07-17; open constants below committed
provisionally — they are compile-time constants, not serialization formats, and are
cheap to revise)

The first decision and the first build target (Milestone S in `00-plan-shape.md`). This
document fixes how Ariadne addresses randomness: the structure of the sample coordinate
that the replayable-sampling invariant promises every stochastic decision is a pure
function of.

## Problem statement

A path is determined by a point in the primary sample space $[0,1]^\infty$ — one axis
per stochastic decision. The estimator is an integral over this cube, and the sampler's
job is to place points in it well. Ariadne must decide:

1. **Addressing** — which axis each decision reads, given that paths make variable
   numbers of decisions. The axis index must be well-defined _before_ the path is
   traced (it cannot depend on path history) or replay, stratification, and Metropolis
   all degrade.
2. **Generation** — how the value at (pixel, sample index, axis) is computed: hash,
   low-discrepancy sequence, or something layered.
3. **The contract** — what the rest of the renderer sees: the API by which a material,
   light, or medium requests its random numbers, identically on CPU and GPU.

## Requirements, by consumer

Each planned consumer of randomness, and what it demands of the design. Consumers
marked _(paper occupant)_ are not being built now; they are sketched here concretely
enough to discipline the design, per the plan-shape rules.

**Unidirectional spectral PT (milestone 1 — the real consumer).** Per sample: 2 axes
for film position, ~1 for wavelength, ~2 for lens when non-pinhole. Per bounce: 2–3
axes for BSDF sampling (lobe choice plus direction), 2–3 for light sampling (light
choice plus point on light), 1 for Russian roulette. Media add per-segment decisions
(distance sampling, channel/wavelength decisions) — the addressing scheme must have
room for per-_segment_ as well as per-_vertex_ decisions even though media come later.

**Single-path replay / the CPU microscope (milestone 1).** Given (pixel, sample index),
reproduce every decision in isolation, on either side, in any order — which requires
random access: the value at an axis must be computable without generating its
predecessors. This rules out any generator whose state must be advanced sequentially,
unless axes are addressed into it by explicit index.

_How costly is this constraint?_ Nearly free, and overdetermined. It excludes only
classically-threaded stateful PRNGs; every modern high-quality sampler is
random-access by construction — counter-based hashes by definition, Owen-scrambled
Sobol as a direct formula in (index, dimension) (Burley advertises "arbitrary sample
order" explicitly), tabulated PMJ/blue-noise sets by lookup, Halton and lattices by
formula. GPU rendering pushed the whole field to this form because wavefront execution
cannot carry sampler state anyway. No higher-quality sequential-only tier exists to
forgo. And three other requirements (hot-record size, PSSMLT lazy overlay, correlated
comparisons) each independently force the same property — dropping replay would
unlock nothing. The residual cost, a few extra ALU ops per decision versus advancing
cheap state, inverts on our machine: sequential state would ride the hot record and
pay bandwidth per bounce, the scarcer resource.

**Low-discrepancy backends (planned, early).** Stratified sequences (Sobol family)
get their variance reduction from axis identity: the pairing of decision → axis must be
stable across all paths of a pixel, or stratification actively hurts. They also have
practical dimension limits and known quality decay in high dimensions — the prior-art
survey below reports how production systems pad/reuse dimensions past the useful limit.

**PSSMLT (paper occupant).** A Metropolis mutation perturbs the coordinates of an
existing point in $[0,1]^\infty$ and re-traces. Requirements: (a) axis meanings stable
across path shapes, so a small perturbation usually yields a structurally similar path;
(b) lazy evaluation — a mutated path may consume axes the original never touched, and
their values must be well-defined on demand (Kelemen's lazy scheme); (c) an overlay
mechanism: the tracer reads coordinates from a stored/mutated vector instead of the
generator, behind the same API. Consequence for now: the contract must have a seam
where "generator" can be replaced by "stored vector + fallback generator," even though
only the generator is built.

**Guiding / differentiable / correlated comparisons (paper occupants).** All want
correlated sampling: re-render with a parameter changed but identical randomness.
Satisfied automatically by pure-function generation keyed on (pixel, sample, axis) —
noted here because it forbids "convenience" seeding from anything that varies across
runs (time, frame count, buffer addresses).

**GPU wavefront execution (milestone 1).** Between kernel stages a path carries only
its identity (pixel, sample index) plus at most a few bytes of sampler state. Any
scheme requiring large per-path sampler state in the hot record is disqualified —
ideally the state is _zero_ bytes beyond identity plus the bounce counter the record
already carries.

## Prior art

Read from sources 2026-07-16. URLs at the end of the section.

**PBRT-v4, CPU sampler interface.** Sequential consumption: `StartPixelSample(pixel,
sampleIndex, [startDimension])`, then `Get1D()`/`Get2D()` advance an implicit dimension
counter in call order. Determinism is a stated contract ("all samplers … generate
precisely the same sample coordinate values for a given pixel and sample index across
multiple runs"). The book warns that the scheme is fragile by construction: integrator
code "should … be carefully written so that it consistently consumes sample
dimensions," because history-dependent consumption "thwart[s] efforts by the sampler to
provide well-distributed sample points." I.e., pbrt's CPU API is sequential addressing
made safe only by authorial discipline.

**PBRT-v4, wavefront GPU integrator — the decisive datum.** No sampler state crosses
kernel boundaries. Each stage re-derives the dimension arithmetically from path depth:

```cpp
int dimension = 6 + 7 * w.depth;
if (haveMedia) dimension += 2 * w.depth;
```

— a fixed base block (camera/film/wavelength) plus a fixed per-bounce stride (7, or 9
with media), after which the sampler is re-seeded from (pixel, sample index) and jumped
to that dimension. The sample-generation calls are "carefully ordered … to match their
use in the VolPathIntegrator so that the two integrators use the same sample values."
So pbrt, when it meets a machine shaped like ours, lands on exactly fixed per-bounce
blocks — but keeps the sequential CPU API and buys CPU/GPU agreement with hand-enforced
call ordering.

**Blender Cycles — semantic addressing as a first-class design.** The
`PathTraceDimension` enum names every decision's slot within a bounce block:
`PRNG_TERMINATE = 0`, `PRNG_LIGHT = 1`, `PRNG_SURFACE_BSDF = 3`, etc., with volume
slots overlapping surface slots (a vertex is one or the other), separate block layouts
for subsurface random walks, and a per-bounce stride of `PRNG_BOUNCE_NUM = 16` —
commented "high enough number so we don't need to change it when adding new dimensions,
low enough so there is no uint16_t overflow." Generation is stateless and
random-access: a per-pixel scramble (hash, or Morton-based nested scramble for blue
noise) plus tabulated-Sobol or Sobol–Burley lookup indexed by (sample, dimension).
Grouped decisions use joint 2D/3D/4D sample calls, with the guidance that adjacent
dimensions are better stratified, so the most important decisions sit early in the
block.

**Burley 2020, hash-based Owen scrambling.** Two facts matter here. (1) The technique
evaluates Owen-scrambled Sobol on the fly "for sequences of indeterminate length and
dimension and in arbitrary sample order" — i.e., a production-grade low-discrepancy
backend that satisfies our random-access replay requirement outright. (2) The padding
rationale: high-dimensional Sobol _degrades_ — the (t,s) quality parameter grows with
dimension (4D has t = 3, five dimensions t = 5, six–ten t = 8, 11, 15, 19, 23), and
advantageous convergence needs sample counts on the order of 2^t — so practice is
small jointly-stratified dimension groups, reused ("padded") to higher dimensions via
hashed nested uniform shuffling that decorrelates the reuse. Design consequence:
nobody should design for one globally-stratified 100-dimensional sequence; the winning
structure is small stratified groups + decorrelated padding, which per-bounce blocks
accommodate naturally.

**Kelemen et al. 2002 (PSSMLT).** Mutations are "realized in the infinite dimensional
unit cube of pseudo-random numbers and these points are transformed to the path space
according to BRDF sampling, light source sampling and Russian roulette" — with local
(small-step) and global (large-step) mutations, and coordinates evaluated lazily as the
re-trace consumes them. Confirms the requirements already listed: stable axis meaning,
lazy evaluation, and an overlay seam where stored/mutated coordinates replace the
generator behind the same API.

**Jarzynski & Olano 2020 (GPU hash functions).** Evaluated hash quality (TestU01) vs.
GPU speed; the PCG family sits on the Pareto frontier, with `pcg4d` the recommended
multidimensional-in/out hash at the quality end. Candidate baseline generator.

**Synthesis.** Every surveyed system converges on stateless generation keyed by
(pixel scramble, sample index, dimension index); both GPU systems use fixed per-bounce
strides. The genuine fork in the prior art is the _API_: pbrt exposes sequential
consumption and makes fixed addressing an internal detail enforced by call-ordering
discipline; Cycles exposes the addressing itself, semantically, by name. For Ariadne
the choice is clear-cut: semantic addressing makes CPU/GPU agreement — the property
pbrt buys with "carefully ordered calls" — true _by construction_, and it is the
replay- and Metropolis-friendly form. We diverge from pbrt's API and follow Cycles,
knowingly.

Sources: [pbrt-v4 Sampling Interface](https://pbr-book.org/4ed/Sampling_and_Reconstruction/Sampling_Interface),
[pbrt-v4 Sobol Samplers](https://pbr-book.org/4ed/Sampling_and_Reconstruction/Sobol_Samplers),
[pbrt-v4 Wavefront Path Tracer Implementation](https://pbr-book.org/4ed/Wavefront_Rendering_on_GPUs/Path_Tracer_Implementation),
[Cycles `pattern.h`](https://github.com/blender/cycles/blob/main/src/kernel/sample/pattern.h),
[Cycles `types.h` (PathTraceDimension)](https://github.com/blender/cycles/blob/main/src/kernel/types.h),
[Burley 2020, JCGT](https://jcgt.org/published/0009/04/01/),
[Kelemen et al. 2002](http://cg.iit.bme.hu/~szirmay/paper50_electronic.pdf),
[Jarzynski & Olano 2020, JCGT](https://www.jcgt.org/published/0009/03/02/).

## Proposal

Three layers, each a pure function of the layer below, identical on CPU and GPU.

**1. Addressing — semantic, fixed-stride blocks.** The axis index is

```
axis = BASE_SIZE + bounce · BOUNCE_STRIDE + slot
```

where `slot` comes from a single named registry (one TypeScript source of truth,
mirrored into WGSL constants): the base block holds per-sample decisions (film x/y,
wavelength, lens u/v, …); the bounce block holds named per-vertex slots (BSDF lobe,
BSDF direction u/v, light selection, light point u/v, Russian roulette, …) with
reserved headroom, Cycles-style — propose `BOUNCE_STRIDE = 16`. Media decisions
(distance sampling, channel selection) get slots within the bounce block, following
Cycles' overlap observation that a given block region can serve surface-or-volume since
each event is one kind; whether overlap or disjoint slots is cleaner is an open
constant. Call sites never do arithmetic: they ask for `(slot, bounce)` by name.

**2. Generation — a stateless hash, with a low-discrepancy seam.** The baseline
generator is a counter-based hash (pcg4d-family, exact choice an open constant) of
(pixel scramble, sample index, axis) → [0,1). Stateless, random-access, branchless,
trivially identical in TypeScript (u32 arithmetic via `Math.imul`/`>>> 0`) and WGSL.
The backend seam is the function signature itself — `value(coord) → [0,1)` — behind
which an Owen-scrambled Sobol–Burley backend can later serve small jointly-stratified
groups with hashed-shuffle padding, per the survey. No dimension limit exists in the
hash backend; the Sobol backend's limits are absorbed by its own padding scheme.

**3. The consumer contract — and the PSSMLT seam.** Consumers hold a lightweight
`SampleStream` view bound to (path identity, bounce) and request named decisions
(`stream.bsdfDirection()` → 2 values, etc.). The stream reads from a _provider_: the
generator in normal rendering; a stored-and-mutated coordinate vector with generator
fallback for future PSSMLT; a scripted vector for debugging (force a path down a chosen
branch). The provider interface is the overlay seam — designed now, one implementation
built now.

**Why this satisfies every requirement:** CPU/GPU agreement and exact replay hold by
construction (pure function of path identity + named axis — no consumption ordering
anywhere); Sobol backends get stable axis identity; PSSMLT gets stable meanings, lazy
evaluation, and the provider seam; the wavefront hot record carries zero sampler bytes
(bounce counter and pixel/sample identity are already there); correlated comparisons
hold because nothing run-varying enters the key.

**Costs, stated honestly:** unused axes within blocks (harmless for a hash backend;
for Sobol backends the per-group padding structure sidesteps it); a fixed
decisions-per-bounce budget (mitigated by reserved headroom and by the stride being a
compile-time constant that can change — it is not a serialization format); and slot-map
governance (adding a decision means touching the shared registry — which is exactly
where a new decision _should_ be visible).

## Open constants — provisional commitments for the build

- `BOUNCE_STRIDE = 16` (Cycles' choice and rationale: headroom without overflow risk).
- Slot map: named base block (film x/y, wavelength, lens u/v, time) and bounce block
  (BSDF lobe / u / v, light select / u / v, roulette), with slots 8–13 of each bounce
  block reserved for media decisions — disjoint from surface slots for now; the
  Cycles-style overlap optimization is a later representational tweak.
- Generator hash: `pcg4d` (Jarzynski & Olano's quality-end recommendation).
- No maximum bounce count: the hash backend is unlimited; low-discrepancy backends
  handle high axes with their own padding when they arrive.

## Build plan (Milestone S)

All CPU-side TypeScript; the WGSL mirror of the generator follows with milestone 0,
which will host and test it. Layout:

```
src/sampling/
  README.md       folder doc: the mathematics and the contracts (teaching style)
  dimensions.ts   the addressing scheme: slot registries, axisOf, the constants
  pcg4d.ts        the hash, u32-exact in TS (cited: Jarzynski & Olano 2020)
  provider.ts     SampleKey, SampleProvider; Hash / Overlay / Recording providers
  stream.ts       SampleStream: named-decision API over a provider
  index.ts        public surface
tests/sampling/   addressing, generator exactness, providers, statistics
```

One design detail fixed at build time, worth its own note: the generated value is
`(hash >>> 8) * 2^-24` — the top 24 bits only. Every emitted value is therefore
**exactly representable in f32**, so the CPU (f64) and GPU (f32) sides will see
bit-identical random values, eliminating threshold-divergence in stochastic decisions
at the source. 24 bits is the effective resolution f32 sampling has anyway; nothing is
lost.

Test obligations: determinism and cross-instance agreement; f32-exactness of every
value; addressing injectivity (no axis collisions across blocks/bounces); overlay
override-and-fallback semantics (the PSSMLT seam); recording provider transcripts (the
microscope seam); uniformity (chi-square), moment, and adjacent-axis independence
checks under fixed seeds.
