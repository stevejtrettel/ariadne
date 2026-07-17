# References — Wavefront Architecture

Sources on how production wavefront path tracers structure kernels, queues, and
dispatch. Consulted for `docs/design/02-platform-probes.md` (read 2026-07-17).

- **pbrt-v4, "Mapping Path Tracing to the GPU"** — https://www.pbr-book.org/4ed/Wavefront_Rendering_on_GPUs/Mapping_Path_Tracing_to_the_GPU
  The decomposition rationale: "execution in each kernel can start out fully
  converged," and "simple kernels can use fewer registers and reap benefits in more
  effective latency hiding." Stage list (camera rays, intersection, media, emission,
  per-material shading, shadow rays) — the deeper read on state placement and
  material sorting is deferred to milestone 1.
- **Laine, Karras, Aila 2013, "Megakernels Considered Harmful: Wavefront Path
  Tracing on GPUs" (HPG)** — https://research.nvidia.com/sites/default/files/pubs/2013-07_Megakernels-Considered-Harmful/laine2013hpg_paper.pdf
  The canonical empirical case for wavefront: control-flow divergence under SIMT
  plus high register usage (worst-case allocation across all materials) hurt
  megakernels, "especially prominent when using materials that are expensive to
  evaluate"; wavefront wins on real multi-material scenes. Read against our P5
  result: their two decisive factors — N-way material divergence and register
  pressure — are exactly what P5's binary ALU toy does not model.
- **pbrt-v4, "Implementation Foundations" (Work Queues)** — https://www.pbr-book.org/4ed/Wavefront_Rendering_on_GPUs/Implementation_Foundations
  WorkQueue = atomic counter + SoA item storage ("threads in a thread group access
  contiguous locations"). The key dispatch fact behind probe P3's strategy (c): pbrt
  launches kernels at `maxQueued` threads and early-outs excess ones, because reading
  the queue size back "would require synchronization with the GPU." Also the
  assumption that hardware aggregates atomic adds across a thread group (probe P6's
  hypothesis).
