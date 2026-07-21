# 06 — The CPU/GPU Twin: organization, precision, and verification

**Status:** Accepted (owner approval 2026-07-17, including the measured tier-2
verdict from experiment 003. Part 2 — path-level comparison semantics, the
replay bridge proper — written 2026-07-17 from the implemented fork protocol
after both named dissections ran; see experiment 007.)

Every piece of invariant-bearing mathematics in Ariadne exists twice — once in
TypeScript, once in WGSL — for the life of the project (design/00's standing-
companion rule). This document fixes how that permanent twinning is organized:
the role taxonomy of `src/`, the precision policy, the strength classes of
twin pairs, and the verification tiers each class owes. It exists because the
owner (correctly) pressed on two things at once: that a substrate split
("cpu code" / "gpu code") would not survive the project's growth, and that
accretion without named structure is how projects get trapped.

## The role taxonomy of `src/`

Four roles, defined by admission tests rather than substrate. Every new file
answers three questions in order:

1. **Would it appear in a mathematical writeup of the algorithm?** → a
   **domain module**: `sampling/`, `spectral/`, `propagator/`, `geometry/`,
   `materials/`, `endpoints/` (later `media/`, …). Pure functions; no device,
   no I/O, no representation policy. Each holds its TS and WGSL twins side by
   side with one README teaching the math once. The domain names are words
   from the project's own transport vocabulary — this is the top-down
   organization, derived from the math rather than from code taste.
2. **When it disagrees with the engine, is the presumption that the engine is
   wrong?** → **`reference/`**: the executable definition. Naive on purpose,
   f64, semantics authority; allowed to be slow, forbidden to be clever.
   Grows one subfolder per algorithm as the census grows, always in the naive
   style — it scales with the mathematics, never with the machine.
3. **Does it exist because of how the machine works, rather than what the
   math says?** → **`engine/`**: the performance-bearing renderer — kernels,
   records, queues, scene packing, host orchestration, device management —
   regardless of which processor executes it. Plan-shape's scope rule: purely
   representational machinery exists only here.
4. Otherwise it is an **instrument** → `probes/` (the permanent harness plus
   disposable measurement kernels) — or a page under the app entries.

The accretion audit (design/00, owner-pinned): at every second-occupant
moment — a port, a new backend, a new milestone — check consumers for inline
math. Inline math in `reference/` or `engine/` is either propagator
vocabulary or belongs in a domain module; the 2026-07-17 audit caught exactly
this (the missing propagator boundary) one module before it would have been
duplicated into WGSL. A dedicated top-down system-architecture document is
owed at the end of milestone 1, before milestone 2 — committed, not vague.

## Precision policy

**f32 on the GPU is forced** (no portable f64 in WGSL — the platform doc).
**f64 on the CPU is chosen**: the reference is two oracles at once — a
_semantics_ first attempt (is the algorithm right?) and a _precision_ first attempt (is f32
adequate here?) — and only a genuinely higher-precision reference can
separate those questions. When the sides disagree, the structure of the
disagreement is the diagnosis: ulp-scale scattered noise is f32 being f32;
structured or growing error is a bug.

**The f32-specified exceptions** are precisely the inputs to stochastic
_decisions_, where a last-ulp wobble could fork a path's structure rather
than perturb its values: the sample values (the 24-bit convention,
design/01) and the wavelength map (design/04, `Math.fround` discipline).
Continuous quantities tolerate ulp wobble; decisions do not; the f32-specified
set is exactly the decision inputs and is expected to stay small.

(A third mode — an f32-_emulated_ CPU trace to pinpoint where a specific path
forks — is a plausible future microscope instrument. Named, not built.)

## The three strengths of twin

1. **Bit-exact twins** — integer or f32-specified math: `pcg4d`, axis
   addressing, the wavelength map, record layouts (once the utility exists).
   One function in two syntaxes; any divergence is a bug by definition.
2. **Tolerance twins** — f64-CPU / f32-GPU math functions: intersection,
   BSDF sampling and evaluation, light sampling, camera raygen, spectrum
   interpolation, the propagator operations. The same mathematics at two
   precisions; parity is a measured bound, not an identity.
3. **Structural twins** — the consumers: the naive integrator loop vs. the
   wavefront kernels. Deliberately _not_ code twins (the reference is not a
   port of the GPU architecture); their agreement is verified end-to-end —
   statistically over images, and per-path through the replay bridge (part 2
   of this document) — never function-by-function.

## Conventions for twin pairs

- Same names modulo case (`pathWavelengths` ↔ `path_wavelengths`), same
  argument order, same constant names; the WGSL file mirrors the TS file's
  section structure. A twin is reviewable by reading the two files side by
  side.
- One README per domain folder stating the math, each function's tier, and
  any f32-specification notes.
- **Parity obligations are data, not bespoke probes:** each domain module
  exports its mirror-test manifest — function, tier, deterministic input
  grid, expected values — and one generic runner on the probes page executes
  all of them under the milestone-0 discipline (poisoned buffers, error
  surfacing on). P1 established the pattern; the runner generalizes it.
- Shared constants are verified **behaviorally** (evaluate on both sides,
  compare), never by parsing source text.

## Verification tiers, and one open platform question

- **Tier 1 (bit-exact class):** dense or exhaustive input grids, exact
  equality, hard pass/fail.
- **Tier 2 — measured ulp bounds (the wavelength map's verdict, experiment
  003):** WGSL implementations are permitted to contract float expressions
  into FMAs and evaluate under fast-math, and on device row 1 they
  measurably do something of the kind: the wavelength map came back **≤1 ulp
  (hero) / ≤2 ulp (rotation), not bit-exact** — ~2% of full-mantissa inputs
  differ, and a bitcast barrier does not restore exactness (mechanism
  consistent with fusion-through-the-barrier; unconfirmed, recorded). The
  convention therefore stands in its pre-registered fallback form: an
  f32-specified map with a **measured, per-device, gated ulp bound** (the
  parity suite's `ulp` tier). Harmless by construction: every λ consumer is
  continuous, and stochastic decisions consume raw sample values
  (integer-derived, bit-exact per P1). The bound — not bit-exactness — is
  the portable contract; new device tiers re-measure it.
- **Tier 3 (tolerance class):** per-function probes on deterministic grids
  including adversarial cases (grazing hits, edge hits, near-tangent
  samples), a relative-error gate (~1e-5 initial), and **reported observed
  maxima** — those numbers become the empirical basis for part 2's path
  comparison tolerances.

## Part 2 — Path-level bridge semantics (the fork protocol)

Written from the implemented protocol (`src/reference/compare-transcripts.ts`,
design/07's instrument) after the two named dissections of experiment 007 —
against real cases, as promised.

**The transcript is the comparison unit.** Both sides produce one
`PathTranscript` (reference/transcript.ts): the CPU through `PathObserver`
hooks inside the real integrator (values recorded are the values computed —
never a re-derivation; hash-gated invisible when absent), the GPU by decoding
a poisoned, per-path trace buffer (engine/trace-layout.ts — the machine-shaped
half). The comparator is machine-blind: sides are "a" and "b"; by convention a
is the f64 first attempt.

**Structural comparands, in decision order.** Per bounce: hit-vs-miss →
primitive identity → quad-triangle identity → event kind → delta lobe →
roulette survival. The first disagreement is **the fork**: comparison stops
field-diffing and reports the forking comparand with both sides' values and
their f32 ulp gap — a lobe fork reports (u_lobe, F_a, F_b); an intersection
fork the two (prim, t) pairs; a roulette fork (u, q_a, q_b). Two structurally
different paths are different mathematical objects; coordinate diffs past the
fork are noise and are not produced.

**Pre-fork field diffs at measured scales.** Up to the fork, every shared
field is diffed against the parity scales experiments 004/005 measured
(positions/directions ~1e-5, pdfs ~1e-6, accumulated values ~1e-5), with two
codified refinements: vector components are normalized by the vector
magnitude (a wall on a coordinate plane must not inflate an absolute wobble
into a relative alarm), and the wavefront engines' emissive-MIS pdf carries
an annotated looser scale (the documented offset-origin approximation in the
record's position — a known ~1e-5-scale effect, never reported as a finding).

**Two-layer semantics (experiment 007's lesson):** the fork line is where
divergence _manifests structurally_; flagged pre-fork diffs are where it
_originates_. The glass-firefly dissection walked a bounce where the two
sides were ~120 scene units apart yet structurally aligned (same primitive,
same lobe) — the protocol correctly kept walking and flagged `hit.t` at
rel ≈ 1 one bounce before the fork. Read reports accordingly: order-1 flagged
diffs before the fork are the mechanism; the fork is its first structural
consequence.

**Non-structural divergences are notes, not forks.** NEE visibility flips,
NEE-presence mismatches, and emissive-presence mismatches change radiance but
not path shape; they are reported as annotated notes (the R2 dark pixel is
exactly such a case — no fork anywhere, one shadow-ray visibility note
carrying the entire pixel).

**Depth-limit semantics.** The wavefront engines stop before sampling a
final-bounce extension that no wave could trace; the CPU and R0 sample one
anyway (it cannot contribute). At bounce maxDepth−1 the extension and
roulette comparisons are skipped and a terminal-kind mismatch there is
expected engine semantics, noted rather than forked.

**Statistical image agreement** (the R0 gate's criteria, in use since
experiment 005): same-seed mean images compared by meanY ratio, mean and max
per-pixel relative luminance difference (denominator floored at 1% of mean
luminance), and the dark-pixel fraction (acne indicator); the compare
instrument now also names the argmax pixel — the microscope's natural first
target. Image-level metrics locate; the microscope explains.
