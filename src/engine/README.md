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

## Contents

- `assemble.ts` — shader assembly: ordered concatenation of hand-written WGSL
  snippets, `enable`-directive hoisting only (design/00: cat, not codegen).
- `device.ts` — device acquisition and capability reporting (detect optional
  features, never require them; uncaptured-error surfacing always on).
- `scene-pack.ts` — Scene → GPU buffers (primitive records, deduplicated
  spectrum tables per spectral.wgsl's layout contract, interleaved CIE).
- `r0-megakernel.wgsl` + `r0.ts` — R0, the megakernel instrument (design/03):
  the reference integrator's structural twin in one kernel, verified against
  it by experiment 005 (same-seed per-pixel agreement at f32-arithmetic
  scale). Not a candidate architecture — the baseline-cost vehicle.
- `record-layout.ts` + `path-record.wgsl` — the design/05 record: the
  TS-side byte-offset authority emitting the WGSL queue-access snippet (AoS
  adopted, experiment 002), and the hand-written semantic lane accessors.
- `wavefront.ts` + `raygen.wgsl` / `wavefront-shade.wgsl` /
  `r1-wavefront.wgsl` / `r2-wavefront.wgsl` / `setup.wgsl` — the wavefront
  renderers (design/03): records-in-queues, double-buffered, setup-kernel →
  indirect-dispatch chains; R1 (fused, the adopted default per experiment 001) and R2 (split intersect/shade) share one shade core.
- `light-wavefront.ts` + `light-wavefront.wgsl` — the light tracer's engine
  occupant (design/09): emission raygen → fused light bounce (intersect,
  connect-to-camera, splat, extend, roulette) → per-wave resolve, on the
  same queue machinery. The film splat plane is the P7-chosen fixed-point
  u32 idiom (experiment 009: bit-reproducible, flat under contention);
  `resolve_splats` drains it into the float film once per wave, bounding
  overflow. The camera side of a splat is `camera_connect`
  (endpoints.wgsl, parity-gated). The light-path microscope, a design/09
  named deferral, was since built under the design/07 amendment: guarded
  trace writes in these kernels, layout below (`light-trace-layout.ts`).
- `render-shared.ts` + `scene-common.wgsl` — shared host plumbing and the
  kernel-side scene layer (uniforms, packed-scene decode, film).
- `trace-layout.ts` + `trace.wgsl` — the path microscope's dump (design/07):
  a poisoned per-path trace buffer written by guarded single-writer vec4
  records in all three R-ladder kernels, decoded host-side into the shared
  `PathTranscript` type (reference/transcript.ts). `traceSample(px, py, s)`
  on both renderer classes; zero cost when the debug uniform is clear.
- `light-trace-layout.ts` + `light-trace.wgsl` — the _light_ microscope's
  dump (design/07 amendment): a distinct layout (per-vertex camera-connection
  record where the camera path carries emissive+NEE), guarded writes in the
  light kernels over the shared `trace` binding, decoded into the light-family
  `PathRecord` (reference/path-data.ts). `LightWavefrontRenderer.traceSlot`;
  the splat arithmetic is byte-identical with or without tracing (verified by
  the unchanged light twin bridge).
