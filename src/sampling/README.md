# sampling/ — primary sample space

Every stochastic decision the renderer makes is a pure function of an
explicit **sample coordinate**: a path is a point in [0,1)^∞, one axis
per decision, and the estimator is an integral over that cube. This
module is that commitment made executable — the addressing scheme, the
generator, and the consumer contract, identical on CPU and (when its
WGSL twin lands with the engine stage) GPU. Design authority:
`docs/design/01-sample-coordinates.md`.

## The three layers

1. **Addressing** (`dimensions.ts`) — semantic, fixed-stride blocks:
   `axis = BASE_SIZE + bounce·BOUNCE_STRIDE + slot`, with slots named
   in one registry. The axis of a decision depends only on (bounce,
   decision kind), never on path history — which is what keeps replay
   exact, keeps low-discrepancy axis identity stable, and gives PSSMLT
   mutations stable meaning. Light paths read the base block through
   emission aliases (`EndpointSlot`), so both subpath families share
   one scheme.
2. **Generation** (`pcg4d.ts`) — a stateless counter-based hash
   (Jarzynski & Olano 2020) of (pixel, pixel, sample, axis⊕seedMix).
   Values take only the top 24 bits (`u32ToUnitF32`), so every emitted
   value is exactly representable in f32: the f64 reference and the
   f32 engine see bit-identical randomness, and stochastic decisions
   cannot fork on the random value itself.
3. **The consumer contract** (`stream.ts`, `provider.ts`) —
   `SampleStream` hands out named decisions over a `SampleProvider`:
   `HashProvider` for rendering, `OverlayProvider` (stored coordinates
   with generator fallback — the PSSMLT and debugging seam),
   `RecordingProvider` (the microscope's transcript of consumed
   randomness). Zero sampler bytes ride the hot record: identity plus
   the bounce counter regenerate everything.

## The binding constraint

This module is **seed-compatible with the first attempt by construction**
(docs/architecture/04-rewrite-plan.md §6, owner-approved): the hash,
the value construction, and the axis numbering are quarried from the
verified first attempt implementation and pinned by `tests/sampling/
first-attempt-parity.test.ts`. Same seed ⇒ same paths as the first attempt ⇒ every
rewrite gate is a per-path, per-decision comparison. Do not change
the arithmetic here; a generator upgrade (e.g. an Owen-scrambled
Sobol backend behind the same `value(axis)` seam) is a new provider,
not an edit to this one.

## Named seams (not built)

- **Low-discrepancy backend** — behind `SampleProvider.value`; the
  addressing already gives it stable axis identity (design/01).
- **Subpath-region axis extension** at BDPT (doc 02 §15):
  `axis = subpath·REGION + block`, current formula = the camera=0
  degenerate case.
- **Indexed decision families** at media (doc 02 §15):
  `stream.nullFlight(k)` for unbounded per-segment decisions; the
  named slots here are consumed at most once per bounce.
- **WGSL twin** — lands with the engine stage, under the parity
  harness, per the twin obligation of doc 04 §2.
