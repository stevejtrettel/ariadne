# measurement/

**Bucket:** Is — Camera · **Status:** built (Stage 3, design/13)

The questions asked of the light field — the W side of I_j = ⟨W_j, L⟩
(doc 03 §1), factored as **sensor × grid × filter**. Pure description: no
storage, no randomness. The border rhyme (design/13 §0): _the measurement
asks, the estimator answers, the film remembers, the development displays._

The sensor (endpoints/) stays continuous and resolution-free; the grid here
is the ONE writer of film discreteness — two filter-aware maps, `filmPoint`
(pixel + the two film axes → an importance-sampled film point, weight 1) and
`cover` (film point → covering pixels with normalized filter weights).
Filters are separable 1-D profiles as measures (declared density + clipped
inverse-CDF sampler): **box** (the parity occupant — first-attempt jitter
bit-for-bit) and **tent** (the seam-proving overlap occupant) now;
Gaussian/Blackman–Harris later; negative lobes refused with a trigger.
`Contribution` — (pixel, spectral value, λ, wavelength-pdf) — is the entire
interface between answering and remembering; the film itself (cells, counts)
lives with the executions (doc 02 §10, `executions/definition/film.ts`).

This module carries **no occluding body** (a sensor is a probe, doc 03 §1)
and neither imports nor is imported by `scene/` — the driver pairs them.

Refs: doc 03 §1, doc 02 §10, design/09, design/13.
