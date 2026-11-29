# 05 — The Hot Record: what a path carries between stages

**Status:** Accepted (owner approval 2026-07-17; layout — AoS vs chunked hybrid —
is deliberately left to experiment 002; this document fixes the fields, their
types, and the arguments.)

**2026-10-03 correction:** Codex proposed retaining both the surface point
and the offset ray origin without adequately explaining or justifying the
need. That poorly explained idea is withdrawn and removed from the work plan,
not deferred for a later decision. The implemented record remains 64 B.
Its position field holds the offset ray origin; references below identifying
it with the previous surface point describe the existing numerical approximation.

The plan named the opening position (design/00, open question 2): identity,
position, direction, throughput, previous pdf, and flags ride; **everything else
argues its way in**; target ≤ 64 B. Milestone 0 priced the target (P4: ~0.4 ms per
million-path stage per 16 B); design/03 decided records move through queues;
design/04 decided spectral state costs 16 B and a flag bit. This document closes
the decision: the exact field list, the recoverability arguments for everything
excluded, and the priced upgrade paths for the futures that will want back in.

## Problem statement

In the wavefront architecture the hot record **is** the path, representationally:
every stage reads and writes it, and its size multiplies into nearly all memory
traffic (P5c: the residual wavefront tax is precisely per-bounce DRAM round-trips
of record state). Each candidate field faces the same question: is it
reconstructible from what the record already carries — identity being the key to
all randomness (design/01), position being the previous vertex — at less cost than
its residency price? The recoverability rule (design/00) makes "reconstruct" the
default and residency the exception that argues.

## Requirements, by consumer

**Every stage (bandwidth).** The record is read and written per stage per bounce;
at P4's curve each 16 B costs ~0.4 ms per million-path stage pass. 64 B AoS ≈
1.2 ms, hybrid ≈ 0.9 ms per million-path stage.

**MIS at emissive hits (the slice).** When the extension ray strikes the area
light, the weight combines the previous bounce's BSDF pdf with the pdf NEE _would
have_ assigned that direction: the latter needs the light-area pdf converted to
solid angle at the previous vertex — distance² / cos θ_light, where distance comes
from the hit and **the previous vertex is the ray origin the record already
carries**. So the measure-conversion test rides on `position` + `prevBsdfPdf` +
the `PREV_WAS_DELTA` flag (delta events are categorical: the flag suppresses MIS
rather than faking a density — the delta-marking invariant at work). Noted for
later: fancier light sampling (cone-sampled spheres, portals) may want previous
_normal_ context too — pbrt carries a `LightSampleContext` for this; it would be
the headroom's claimant when such lights arrive.

**Replay and addressing (the slice).** Sampling requires (pixel, sample index,
bounce) — nothing else. The record carries zero sampler bytes beyond these;
contrast Cycles' `rng_offset` (consumed-dimension state our fixed addressing
makes unnecessary) and pbrt's `GenerateRaySamples` stage plus stored `RaySamples`
(deleted outright by counter-based regeneration in-kernel).

**Film (the slice).** Radiance never rides: pixel-lifetime state lives in the
stationary per-pixel-sample film buffer (design/03's lifetime principle); shade
stages do uncontended read-add-stores keyed by the carried pixel index.

**R2's hit queue (the slice).** The intersect → shade handoff needs hit
information. Everything heavy is reconstructible: hit point = origin + t·direction;
normal = a pure function of (primitive, point) on an analytic surface. So the hit
record is the ray record with its two reserved lanes occupied by `t` and
`primId` — 64 B for both queue types, no growth. (Prior art concurs: Cycles' isect
stores `t, u, v, prim, object`, not positions or normals.)

**Media with spectral extinction / fluorescence (paper occupants).** These break
the scalar-pdf argument (below) by making path pdfs per-wavelength history
products; the remedy is pbrt-style **rescaled** per-lane pdf ratios (+16–32 B,
priced above). Rescaling (ratios near 1 rather than raw pdf products) is
f32-underflow protection over long paths, recorded here so the future field
arrives in the right form. Seam-ladder row in design/03.

**Wavelength-shifting propagators (paper occupant).** Lanes are sensor-frame
labels (design/04); a stationary spacetime adds zero bytes (pointwise redshift),
the general case adds one achromatic 4 B factor. No milestone-1 impact; named so
the field semantics don't foreclose it.

## Prior art

Read from sources 2026-07-17; annotations in `docs/references/wavefront.md`.

**pbrt-v4 `RayWorkItem`.** Ray, depth, wavelengths + pdfs, pixel index, three
SampledSpectrums (`beta, r_u, r_l` — 48 B of spectral state), previous-vertex
light-sampling context, eta scale, specular flags. The spectral pdf state exists
because pbrt's wavefront integrator is volumetric (spectral majorant transmittance)
and its wavelength pdfs are per-lane — the exact futures our seam ladder prices.
pbrt also duplicates wavelengths into the record for load coherence; our
recompute-from-identity gets coherence and zero bytes.

**Laine et al. 2013.** 212 B/path stationary — but that count includes extension
_and_ shadow rays plus ray-cast result slots, i.e. it spans what we split between
the record, the hit lanes, and in-kernel locals. Not directly comparable; cited as
the scale production wavefronts ran at on 2013 hardware.

**Cycles `state_template.h`.** ~200–250 B/path of production-fat state (eight
bounce counters, guiding/denoising weights, ray differentials). The load-bearing
datum: **`float mis_ray_pdf` — scalar MIS pdf state in a production renderer** —
plus `min_ray_pdf` (filter-glossy heuristic), i.e. the previous-bounce-pdf-scalar
pattern our slice proposes, shipping. (Cycles is RGB; its scalars come from that
degeneracy, ours from the collapse-to-hero commitment — same representation,
independently justified.)

**Synthesis.** All three systems carry: position/direction, throughput, pixel +
sample identity, bounce, flags, and _some_ previous-bounce pdf state. They differ
exactly where their commitments differ: spectral pdf state tracks volumetrics
(pbrt yes, Cycles no), sampler state tracks the sampler's statefulness (Cycles
yes, pbrt no — and we are more stateless than either). Nothing in the survey
argues against 64 B for our commitments; everything fat in their records maps to
a future our seam ladder already prices.

## Proposal

**1. The ray record — 64 B, four `vec4f`s** (the platform's alignment discipline:
every `vec3` donates its fourth lane to a scalar):

| lane group | fields                                                            | bytes | argument                                                                                                                                 |
| ---------- | ----------------------------------------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| vec4 #1    | `position.xyz` + `prevBsdfPdf`                                    | 16    | prefix state, unreconstructible without re-tracing; doubles as previous-vertex context for MIS measure conversion. Scalar pdf: see below |
| vec4 #2    | `direction.xyz` + `bounceFlags` (u16 bounce ∣ u16 flags, bitcast) | 16    | prefix state; bounce is the addressing key; flags: `PREV_WAS_DELTA`, `SECONDARIES_TERMINATED` (reserved, design/04), 14 bits spare       |
| vec4 #3    | `throughput[4]`                                                   | 16    | the running spectral product (design/04); lanes are sensor-frame labels                                                                  |
| vec4 #4    | `pixel` (u32) + `sampleIndex` (u32) + 2 × reserved                | 16    | identity = the key to all randomness and the film address; reserved lanes are the hit record's home and the headroom's named location    |

**2. The hit record** = the ray record with the reserved lanes occupied:
`t` (f32) and `primId` (u32). Hit point and normal are reconstructed in shade
(o + t·d; analytic normal). One record size, two typed queues.

**3. Scalar previous-pdf state, and why it is exact — not a simplification.** The
spectral MIS denominator is Σₖ p(λᵏ)·p(X|λᵏ). The wavelength pdfs p(λᵏ) are pure
functions of identity — recomputed anywhere, zero bytes, surviving the sech²
distribution upgrade. And p(X|λᵏ) = p(X) for all k — wavelength-independent path
sampling — holds across the entire committed roadmap because dispersion collapses
to the hero (design/04): after collapse the path is monochromatic and the state
is scalar again. The conditions that genuinely break it (spectral-extinction
media, fluorescence) are stochastic wavelength-coupled sampling, and they carry a
named seam-ladder row with a priced field (+16–32 B rescaled ratios). The
dividing line, stated once for future arguments: **deterministic geometry stays
reconstructible; stochastic wavelength-coupled sampling forces state to ride.**

**4. What does not ride**, each with its reconstruction: wavelengths and their
pdfs (one hash + rotation from identity, design/04); sample values (addressing
from (pixel, sample, bounce), design/01); accumulated radiance (stationary film,
lifetime principle); hit position and normal (o + t·d; analytic normal from
`primId`); the reverse-pdf / fat-path vocabulary (rebuilt on demand by replay —
the recoverability rule's standing promise, exercised by the CPU microscope, never
resident).

**5. Layout is experiment 002's question.** This document fixes fields and types;
whether the four vec4s pack AoS or chunk into a hybrid is measured on the real
slice, with both forms emitted by the record-layout utility from one field
description (design/00's sanctioned early utility — this table is its input).

## Open constants — provisional commitments

- `pixel` as u32 linear index (resolution-independent film addressing; the
  sampler's (x, y) is one divide away — or the sampler key goes linear too,
  settled at build).
- `bounceFlags` packing: u16 bounce (no maximum-bounce constant anywhere — the
  sampling system promised unlimited) + u16 flags.
- The reserved lanes stay **named** (`reserved0/1` in the ray record; `t/primId`
  in the hit record). The dielectric arrived (experiment 006) **without**
  claiming its lane: the `etaScale` roulette-variance accumulator is deferred —
  it is not correctness (the η² factors cancel over closed enter/exit pairs;
  roulette stays unbiased either way), and the claim collides with R2's hit
  lanes, a conflict to design deliberately when evidence demands it. Reopen on
  measured roulette variance in glass-heavy scenes. Next claimant after that:
  light-sampling context when non-uniform-area lights arrive.

## Build plan (within milestone 1)

The field table above is the record-layout utility's first input: one TypeScript
field description → TS byte offsets + WGSL struct declarations, AoS and hybrid
forms (experiment 002 doubles as the utility's forcing test — any hand-edit to
make a layout work is a finding against its design). Test obligations: TS/WGSL
offset agreement (round-trip a poisoned record through a trivial kernel and
compare field-by-field); flag-word pack/unpack; hit-record reconstruction
(o + t·d and analytic normals against the CPU reference in f64, tolerance per the
replay-bridge conventions when that document lands).
