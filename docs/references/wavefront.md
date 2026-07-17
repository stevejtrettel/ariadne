# References — Wavefront Architecture

Sources on how production wavefront path tracers structure kernels, queues, and
dispatch. Consulted for `docs/design/02-platform-probes.md` (read 2026-07-17) and
re-read in depth for `docs/design/03-wavefront-decomposition.md` (2026-07-17).

- **Laine, Karras, Aila 2013, "Megakernels Considered Harmful: Wavefront Path
  Tracing on GPUs" (HPG)** — https://research.nvidia.com/sites/default/files/pubs/2013-07_Megakernels-Considered-Harmful/laine2013hpg_paper.pdf
  The canonical empirical case, read in full for design/03. Decomposition: three
  stages — a **logic kernel** (all path-tracing bookkeeping: MIS weights,
  throughput update, termination, light sampling, material classification) run
  queue-less over the _entire_ 1M-path pool every iteration; a **material stage**
  (one kernel per expensive material, simple materials combined, "new path"
  generation treated as just another material kernel); a **ray cast stage**
  (extension + shadow kernels, unmodified from Aila et al.). Path state is
  **stationary**: 212 B/path in SoA global memory, queues carry only indices.
  Dense access is recovered structurally — the logic kernel's threads walk the
  pool in order, so SoA reads coalesce (+80% total over AoS; logic +147%, new
  path +790%). Terminated paths are **regenerated in place** (when > half a warp
  idles; +1–5%) to keep the pool full. Warp-ballot software coalescing of queue
  atomics: +40% total. Results: wavefront beats megakernel by 36% / 79% / 221%
  (CARPAINT/CITY/CONFERENCE) — the single-material CARPAINT win shows **register
  pressure alone justifies splitting** ("ray casts can be executed using highly
  optimized, lean kernels... without being polluted by high register usage in,
  e.g., material evaluators"); megakernel thread utilization in CONFERENCE was
  23% vs the wavefront's 53%. Their divergence taxonomy: termination, N-way
  material serialization ("the main source of performance loss"), and
  discrete-BSDF shadow-ray skips. Material→kernel assignment is hand-tuned and
  named "an interesting open problem." Read against our P5 family: their two
  decisive factors (expensive N-way materials, register pressure) are precisely
  what milestone 1's scale lacks — and what its growth will supply.
- **pbrt-v4, "Mapping Path Tracing to the GPU"** — https://www.pbr-book.org/4ed/Wavefront_Rendering_on_GPUs/Mapping_Path_Tracing_to_the_GPU
  The decomposition rationale: "execution in each kernel can start out fully
  converged," and "simple kernels can use fewer registers and reap benefits in
  more effective latency hiding." Megakernel failure mode: "over time all of the
  threads will fully diverge, leading to processing that is less efficient than
  it could be by a factor of the number of threads in a thread group." The
  honest cost: "wavefront ray tracers pay a cost in bandwidth. Because data does
  not persist on-chip between kernel launches, each kernel must read all of its
  inputs from memory and then write its results back to it." And the resolution
  pbrt adopts — the same one our P5c reached empirically: the integrator "fuses
  together multiple stages of the ray-tracing computation in order to reduce the
  amount of memory traffic."
- **pbrt-v4, "Path Tracer Implementation"** — https://www.pbr-book.org/4ed/Wavefront_Rendering_on_GPUs/Path_Tracer_Implementation
  The shipped decomposition, per bounce: GenerateRaySamples → IntersectClosest →
  medium sampling → HandleEscapedRays → HandleEmissiveIntersection →
  EvaluateMaterialsAndBSDFs → TraceShadowRays (subsurface separate). Queues:
  double-buffered RayQueue, EscapedRayQueue, HitAreaLightQueue, basic/universal
  MaterialEvalQueues, ShadowRayQueue, medium queues — **records move through the
  queues** (RayWorkItem: ray, depth, wavelengths, pixel index, throughput and
  pdf spectra, previous-vertex context, eta scale, specular flags). Crucially,
  _pixel-lifetime_ state does not ride: PixelSampleState is a stationary SoA
  store, because "in a purely queue-based model, a substantial amount of memory
  bandwidth would be consumed passing it along from kernel to kernel until the
  end" — while hot fields (wavelengths) are **duplicated into queue records**
  anyway since after shuffling, reads from the pixel store "would be highly
  incoherent" but queue-record loads "are coherent across the thread group."
  I.e., residence follows state lifetime and access coherence, not purity. The
  CPU records a fixed loop to maxDepth with no readback: "the CPU has no
  visibility into the state of the ray-tracing calculations on the GPU."
- **pbrt-v4, "Implementation Foundations" (Work Queues)** — https://www.pbr-book.org/4ed/Wavefront_Rendering_on_GPUs/Implementation_Foundations
  WorkQueue = atomic counter + SoA item storage ("threads in a thread group access
  contiguous locations"). The key dispatch fact behind probe P3's strategy (c): pbrt
  launches kernels at `maxQueued` threads and early-outs excess ones, because reading
  the queue size back "would require synchronization with the GPU." Also the
  assumption that hardware aggregates atomic adds across a thread group (probe P6's
  hypothesis).
- **Blender Cycles (Cycles X), `src/device/kernel.cpp`** — https://github.com/blender/cycles/blob/main/src/device/kernel.cpp
  The production kernel roster, read for design/03: init (from_camera / from_bake);
  intersect (closest, shadow, subsurface, volume_stack, dedicated_light, mnee);
  shade (background, light_nee, light_forward, shadow, surface, surface_raytrace,
  volume, volume_ray_marching, dedicated_light); and a scheduling layer of utility
  kernels — queued/active/terminated/sorted `paths_array` builders,
  `sort_bucket_pass` / `sort_write_pass` (**bucket sort of path indices by shader
  before surface shading** — coherence bought with sort passes), and
  `compact_paths_array` / `compact_states`. Path state is stationary SoA; queues
  are index arrays. Notably `integrator_megakernel` ships in the same roster —
  the decomposition is a scheduling choice, not an identity.
- **Blender Cycles, `src/kernel/integrator/state_template.h`** — https://github.com/blender/cycles/blob/main/src/kernel/integrator/state_template.h
  The per-path state roster, read for design/05. ~200–250 B/path (production-fat:
  eight u16 bounce counters, guiding/denoising/pass weights, ray differentials,
  MNEE state). The fields that matter for our record argument: **`float
  mis_ray_pdf` — "PDF of BSDF sampling at the last scatter point" — scalar MIS
  pdf state in a production hot record**; `uint16_t rng_offset` (dimension
  offset — sampler state we carry in zero bytes via bounce-derived addressing);
  and the isect struct stores `t, u, v, prim, object` — **hit distance plus
  primitive identity, not positions or normals** — the reconstruct-don't-store
  choice for hit records, shipping.
