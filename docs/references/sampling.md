# References — Sampling and Randomness

Sources consulted for `docs/design/01-sample-coordinates.md` (read 2026-07-16).

## Renderer implementations

- **pbrt-v4, Sampling Interface** — https://pbr-book.org/4ed/Sampling_and_Reconstruction/Sampling_Interface
  The sequential `Get1D`/`Get2D` sampler API, its determinism contract, and the book's
  own warning that history-dependent dimension consumption breaks stratification.
- **pbrt-v4, Sobol Samplers** — https://pbr-book.org/4ed/Sampling_and_Reconstruction/Sobol_Samplers
  Dimension padding rationale; `NSobolDimensions = 1024` wraparound; ZSobol's
  hash-based per-dimension decorrelation; Owen scrambling's spectral superiority.
- **pbrt-v4, Wavefront Path Tracer Implementation** — https://pbr-book.org/4ed/Wavefront_Rendering_on_GPUs/Path_Tracer_Implementation
  The key datum for design/01: on the GPU, pbrt carries no sampler state between
  kernels and recomputes `dimension = 6 + 7·depth (+2·depth with media)` — fixed
  per-bounce dimension blocks, re-seeded from (pixel, sample).
- **Blender Cycles, `kernel/sample/pattern.h`** — https://github.com/blender/cycles/blob/main/src/kernel/sample/pattern.h
  Stateless generation: per-pixel scramble + tabulated-Sobol / Sobol–Burley indexed by
  (sample, dimension); blue-noise variant via Morton-order nested scrambling; guidance
  that adjacent dimensions stratify better.
- **Blender Cycles, `kernel/types.h` (`PathTraceDimension`)** — https://github.com/blender/cycles/blob/main/src/kernel/types.h
  The production example of semantic dimension addressing: named per-decision slots,
  surface/volume slot overlap within a block, `PRNG_BOUNCE_NUM = 16` per-bounce stride
  with documented headroom rationale.

## Papers

- **Burley 2020, "Practical Hash-based Owen Scrambling," JCGT 9(4)** — https://jcgt.org/published/0009/04/01/
  On-the-fly Owen-scrambled Sobol "for sequences of indeterminate length and dimension
  and in arbitrary sample order" (random access — the replay requirement); the padding
  argument: Sobol (t,s)-quality degrades with dimension (t = 3 at 4D up to t = 23 at
  10D), so use small jointly-stratified groups reused via hashed nested uniform
  shuffling. The intended future low-discrepancy backend.
- **Kelemen, Szirmay-Kalos, Antal, Csonka 2002, "A Simple and Robust Mutation Strategy
  for the Metropolis Light Transport Algorithm," CGF 21(3)** — http://cg.iit.bme.hu/~szirmay/paper50_electronic.pdf
  PSSMLT: mutations in the infinite-dimensional unit cube of uniform numbers,
  transformed to path space by the ordinary samplers; local + large-step mutations;
  lazy coordinate evaluation. Source of the provider/overlay seam requirement.
- **Jarzynski & Olano 2020, "Hash Functions for GPU Rendering," JCGT 9(3)** — https://www.jcgt.org/published/0009/03/02/
  TestU01-quality vs. GPU-speed Pareto analysis of hashes; PCG family recommended,
  `pcg4d` at the quality end for multidimensional input/output. Baseline generator
  candidate.
