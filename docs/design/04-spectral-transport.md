# 04 — Spectral Transport: hero wavelengths

**Status:** Accepted (owner approval 2026-07-17; open constants remain
compile-time-cheap to revise, per the standing convention.)

The transport-model document committed Ariadne to spectral-first transport with RGB
as a degenerate case; the plan committed milestone 1 to hero-wavelength transport.
This document fixes the constants and contracts that commitment left open: how many
wavelengths ride a path, how they are placed and sampled, what spectral state the
hot record carries, what happens at a dispersive event, and how spectra become
pixels.

## Problem statement

The rendering equation extends over wavelength: the estimator integrates over path
space × the visible spectral domain, and a sampled path must carry radiance at
sampled wavelengths. Single-wavelength-per-path transport is correct but wastes the
path — a path whose geometry never depended on wavelength is a valid transport path
for _every_ wavelength — and produces objectionable color noise. Hero-wavelength
transport (Wilkie et al. 2014) fixes this: sample one **hero** wavelength per path,
make **every directional sampling decision from the hero alone**, and let C−1
**companion** wavelengths ride the identical geometry passively, evaluated at the
shared vertices. Wavelengths diverge only when geometry itself becomes
wavelength-dependent (dispersion), which is handled by collapsing to the hero.

Open questions this document closes: the wavelength count C, the placement of
companions, the sampling distribution and its seam, the record footprint, the
collapse semantics, and the film conversion.

## Requirements, by consumer

**The milestone-1 slice (the real consumer).** Four throughput lanes evolving
per-wavelength at shared vertices; NEE/MIS over directions untouched by the
spectral machinery (the wavelength dimension is orthogonal to the light-sampling
MIS); film accumulation in a tristimulus space. The slice's materials (one diffuse,
one non-dispersive specular) have wavelength-_independent_ sampling geometry, so
the collapse path is deliberately unreachable in milestone 1.

**Replay and the CPU bridge (milestone 1).** The wavelengths are stochastic
decisions, so they are pure functions of the sample coordinate: the hero comes from
the base block's `WAVELENGTH` axis, companions from arithmetic. Nothing else may
influence them. Additionally — a convention this document introduces — the
map from unit sample to wavelength is specified in **f32 arithmetic on both
sides** (the CPU reference uses `Math.fround`-disciplined operations for exactly
this function). _Measured status (experiment 003, 2026-07-17):_ the GPU
compilation is **not** bit-identical to fround-by-fround evaluation — it
deviates by ≤1 ulp (hero) / ≤2 ulp (rotation) on device row 1, and the parity
suite gates those bounds permanently. This is harmless by construction: every
wavelength consumer is continuous (piecewise-linear tables), and stochastic
decisions consume raw sample values, which are integer-derived and bit-exact.
The portable contract is the measured bound, per device.

**The hot record (design/05).** Spectral state must cost the record almost
nothing. By the recoverability rule the wavelengths and their pdfs ride nowhere:
any stage recomputes them from (pixel, sample index) for one hash call plus the
rotation arithmetic. What must ride: the four throughput lanes (16 B, `vec4f`-
shaped — the alignment rules smile on this), and one reserved flag bit for
"secondaries terminated" (dispersion state is replayable in principle but stages
need it cheaply).

**Non-uniform spectral distributions (planned, early).** The distribution is a
seam: a pure-function pair `sample: u → λ`, `pdf: λ → density`. The first occupant
is uniform; the on-deck second occupant is the visible-sensitivity distribution
both pbrt and Mitsuba use (closed forms recorded in `references/spectral.md`). The
seam must expose pdf _evaluation at arbitrary λ_ because the spectral MIS weights
(below) sum pdfs over the whole wavelength set. Per the density-with-measure
invariant: these are densities with respect to wavelength measure in nanometers,
and the contract says so.

**Dispersion (paper occupant).** A dispersive Dirac interface (η(λ) in glass)
gives each wavelength a different refracted direction; one geometric path can no
longer carry all four. The standard resolution, adopted here and deferred to its
trigger: **collapse to the hero** — companion pdfs set to zero, hero wavelength-pdf
divided by C (pbrt's `TerminateSecondary`), flag bit set, path continues
monochromatically. Wilkie et al. show the estimator then "regresses to single
wavelength behaviour" gracefully. Trigger: the first dispersive material. Entry
belongs in design/03's seam ladder.

**Wavelength-shifting propagators (paper occupant; owner-raised 2026-07-17).**
Under relativistic propagation a photon does not "change wavelength" — different
local observers measure different frequencies of the same null geodesic. The
invariant formulation: a lane's label is its **sensor-frame wavelength** (a
conserved quantity along the path); the _local_ wavelength at a vertex is a
**propagator-supplied transformation** of it — pointwise-computable in stationary
spacetimes (zero record bytes), one achromatic accumulated factor in general
(4 bytes, scaling all lanes identically); and the wavelength-pdf bookkeeping is a
measure conversion whose Jacobian the propagator supplies — exactly the slot the
density-with-measure invariant reserves. Sampling, replay, and the distribution
seam are untouched: the stochastic decision lives at the sensor, the rest is
deterministic geometry. Milestone 1 assumes wavelengths do not change along a
path (owner-pinned 2026-07-17); this paragraph exists so no call site forecloses
the general case — see the recomputation contract in the proposal.

**Wavelength-dependent emitters (paper occupant).** If light selection ever
importance-samples _by wavelength_ (strongly colored environment maps), path
sampling becomes wavelength-dependent and the full joint MIS of Wilkie eq. 12 is
needed. The light-sampling API must not foreclose evaluating its pdfs at a
non-hero wavelength. Named here so the NEE contract keeps the door open; not
built.

**The sensor/film seam (planned).** Spectral radiance → tristimulus is integration
against response functions. The film accepts a set of tabulated response curves;
the CIE 1931 2° observer is the first occupant, arbitrary sensor responses (or
single-band scientific "films") are future occupants behind the same contract.

## Prior art

Read from sources 2026-07-17; annotations in `docs/references/spectral.md`.

**Wilkie et al. 2014** — the technique itself, read in full. Companion placement by
rotation: $r_j(\lambda_h) = (\lambda_h - \lambda_{min} + \frac{j}{C}\tilde\lambda)
\bmod \tilde\lambda + \lambda_{min}$ over $\tilde\lambda = \lambda_{max} -
\lambda_{min}$, so the set evenly covers the range whatever the hero. Spectral MIS
= balance heuristic over the C "shifted techniques": lane j's contribution is
$f(X,\lambda^j) \,/\, \sum_k p(\lambda^k)\,p(X\mid\lambda^k)$ (their eq. 11).
C = 4 as an engineering choice ("sufficient in practice", SIMD-shaped). Dispersion
regresses to single-wavelength. Measured overhead 3–10%.

**pbrt-v4** — `NSpectrumSamples = 4`, range [360, 830], `SampledWavelengths` with
parallel wavelength/pdf arrays, `SampleUniform` = lerp + stride-with-wraparound
(the same rotation), `SampleVisible` importance sampling, `TerminateSecondary` for
collapse (`pdf[i>0] = 0`, `pdf[0] /= NSpectrumSamples`). Keeps spectral types lean
explicitly for GPU-scale object counts.

**Mitsuba 3** — same constants independently: [360, 830], 4 samples,
`sample_shifted` rotation placement. Contributes the closed-form
visible-sensitivity distribution: $p(\lambda) \propto \operatorname{sech}^2(0.0072
(\lambda - 538))$ with its exact inverse-CDF sampling formula (recorded in the
references file).

**Synthesis.** Unanimous on every axis of the decision: C = 4, range [360, 830],
hero + rotation placement, one shared importance distribution when non-uniform,
collapse-to-hero at dispersion. No divergence from prior art is proposed anywhere
in this document — the design's only novelties are contractual (the seams, the
f32-exact wavelength convention), not algorithmic.

## Proposal

**1. Wavelength set.** C = 4: one hero sampled from the base block's `WAVELENGTH`
axis (one axis, one random number per sample), three companions by the rotation
formula. Under a uniform distribution this is exactly pbrt's `SampleUniform`.

**2. The distribution seam.** `SpectralDistribution` = `{ sample(u): [0,1) → λ,
pdf(λ): density in nm⁻¹ }`, identical CPU/GPU, pure functions of their arguments.
First occupant: `Uniform` on [360, 830]. Second occupant, on deck and not built:
the sech² visible-sensitivity distribution. Swapping occupants changes convergence
only — addressing, replay, and the estimator contract are untouched.

**Amended 2026-07-21 (owner-approved, during the design/11 materials
walkthrough): C is a named constant that compiles to the right code, and
placement is a reserved seam.**

- **C stays a named constant, not a runtime variable.** pbrt's
  `NSpectrumSamples` and Mitsuba's compile-time variants are the precedent, and
  C is load-bearing for the hot record and SIMD width (design/05). The
  commitment is sharpened: the packet width is driven *by* the constant
  `WAVELENGTH_COUNT`, so changing C (RGB `C=3`, hi-fi `C=8`) is a one-constant
  recompile — no literal `4` welded into type shapes. The residual softening
  owed in `spectral/`: the packet types (`Spectral4` for values; materials'
  `SpectralSample` for wavelengths, design/11 §5) are *sized by the constant*
  rather than written as literal 4-tuples. A runtime-variable C is machinery
  with no consumer (design/00) — not built.
- **Placement is a reserved seam.** Today the hero *draw* is swappable
  (`SpectralDistribution`, above), but companion *placement* is fixed to
  Wilkie's even rotation — deliberately, since even rotation covers the band
  uniformly whatever the hero and keeps the spectral MIS clean. Alternative
  placements (a Gaussian spread around the hero, stratified) have no consumer.
  The general form, when one arrives, is a single `SpectralSampler`
  (`u → the whole packet + its pdfs`) unifying hero-draw and placement, of which
  even-rotation-uniform is the first occupant. Reserved in prose, not built.

**3. The estimator contract.** The general form is Wilkie eq. 11: lane j
contributes $f(X,\lambda^j) / \sum_k p(\lambda^k)\, p(X\mid\lambda^k)$. Milestone 1
implements the honest special case: path sampling is wavelength-independent
($p(X\mid\lambda^k) = p(X)$ for all k — true until dispersion), so the weight
factors into the directional pdf times $\sum_k p(\lambda^k)$, and under the uniform
distribution the sum is the constant $C/\tilde\lambda$. The code computes
$\sum_k p(\lambda^k)$ through the seam (four pdf evaluations, recomputed not
stored) rather than hard-coding the constant, so the distribution swap and the
future dispersion bookkeeping (zeroed companion pdfs flow through the same sum)
need no estimator changes. Throughput lanes and pdfs stay separate per the
standing invariant.

**4. Record footprint.** Zero spectral bytes beyond the four throughput lanes
(`vec4f`) and one reserved flag bit (`SECONDARIES_TERMINATED`, unused in milestone
1). Wavelengths and wavelength-pdfs are recomputed per stage from path identity —
**through a single function** whose contract is: sensor-frame wavelengths from
identity; local wavelengths by propagator transformation, which the Euclidean
propagator implements as the identity map. Lanes are sensor-frame labels
everywhere; no call site may assume "local λ = sensor λ" except through that
function (the wavelength-shifting-propagator requirement above).

**5. f32-specified wavelengths, with a measured ulp bound.** `sample(u)` is
specified as an f32 computation on both sides (CPU via `Math.fround`
discipline). Experiment 003 measured the GPU compilation at ≤1–2 ulp from the
CPU evaluation (not bit-exact — the implementation's prerogative under WGSL
float rules); the parity suite gates that bound per device. Table lookups
cannot straddle discontinuities because there are none — every consumer is
piecewise-linear-continuous, which is what makes the ulp bound sufficient.

**6. Dispersion collapse (documented, not built).** `TerminateSecondary`
semantics as above; flag bit reserved; trigger: first dispersive material; seam
ladder entry in design/03.

**7. Film conversion.** Per-lane weighted radiance integrated against tabulated
CIE 1931 2° observer curves → XYZ → linear sRGB, the boring standard pipeline,
behind the sensor-response seam. The CIE tables are the project's first data
asset: acquired from a canonical source (CVRL/CIE) with citation at the site and a
`references/` entry, per the standing rule, when the film is built.

## Open constants — provisional commitments

- `C = 4` (unanimous prior art; `vec4`-shaped on our platform).
- Range `[360, 830]` nm — matches the CIE table domain and both surveyed systems.
  Uniform-first pays mild noise in the low-sensitivity tails; the remedy is the
  distribution upgrade (one function swap), _not_ range narrowing, so the range
  can stay stable across backend swaps.
- CIE table resolution (1 nm vs 5 nm): build-time choice when the film lands.

## Build plan (within milestone 1)

CPU-first in `src/spectral/` (rotation, distribution seam, CIE conversion; folder
README in the teaching style), WGSL mirror alongside the milestone-1 shaders,
verified through the probe harness the way `sampling.wgsl` was (bit-exactness for
the f32-specified wavelength map is a hard pass/fail, P1-style).

Test obligations: rotation coverage and exactness (companions evenly spaced mod
range, agreement with the closed form); distribution pdf normalization and
uniformity; CPU/GPU wavelength parity at the measured ulp bound (experiment
003); CIE conversion sanity (equal-energy
spectrum → the E white point, monochromatic lines → their tabulated chromaticity);
estimator reduction (the general weight equals the trivial average under the
uniform distribution, to guard the seam's algebra).
