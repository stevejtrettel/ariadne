# src/engine — The Performance-Bearing Renderer

The renderer that runs fast on the target machine: kernels, records, queues,
layouts, scene packing, host-side orchestration, device management —
**regardless of which processor executes any given piece**. "Engine" is a
role, not a substrate: most of this folder will be WGSL, but the TypeScript
that records command encoders, packs scenes into buffers, and manages devices
belongs here too, because it exists for the same reason the kernels do.

## The role taxonomy (design/06)

Every piece of code in the project answers three questions, in order:

1. _Would it appear in a mathematical writeup of the algorithm?_ → a domain
   module (`sampling/`, `spectral/`, `propagator/`, `geometry/`,
   `materials/`, `endpoints/`, …), pure and twinned CPU/GPU.
2. _When it disagrees with the engine, is the presumption that the engine is
   wrong?_ → `reference/`: the executable definition, naive on purpose, f64.
3. _Does it exist because of how the machine works, rather than what the math
   says?_ → here. Representations, plumbing, performance.

(`probes/` is the fourth role: measurement instruments.)

Plan-shape's scope rule applies: purely representational machinery — queue
layouts, compaction, indirect dispatch plumbing — exists **only** on this
side; the reference has no equivalent and needs none. Conversely, any math
found inline in engine code should be a call into a domain module or the
propagator vocabulary — inline math in a consumer is the accretion-audit
flag.

## Contents (grows with milestone 1's phases)

- (Phase 1) the WGSL shader assembler and the math-library snippets' homes.
- (Phase 3) the scene pack, the R0 megakernel, host orchestration.
- (later) R1/R2 wavefront stages, queues, the record-layout utility's output.
