# src/materials — Scattering Models

What happens to light _at_ a vertex (the propagator handles _between_ —
docs/overview/01's defining separation). A **domain module**: pure math,
twinned CPU/GPU (`materials.wgsl` arrives with the engine's math library;
parity tier: tolerance).

The milestone-1 census: **Lambertian** (f = ρ/π, cosine-weighted sampling,
pdf = cosθ/π in solid-angle measure) and **Mirror** (perfect specular). The
invariants live in the types:

- `BsdfSample` is a tagged union: a `'continuous'` sample carries f and its
  density _with its measure_ (solid angle), kept separate; a `'delta'` sample
  carries a weight and **no density** — delta events are categorical, never
  assigned fictional continuous densities (docs/overview/03). Delta samples
  also name their lobe and, when a stochastic lobe choice was made, its exact
  comparands (`uLobe`, `fresnelF`) — diagnostic identity for the path
  microscope's transcript (design/07); no arithmetic consumes them.
- `evaluate` returns null on delta materials: a delta BSDF can be sampled,
  never evaluated, and the type system says so. This null is what
  automatically suppresses NEE at specular vertices in any integrator.

- **Dielectric** (the third occupant, built 2026-07-17): smooth
  non-dispersive glass. Reflection with probability F (exact unpolarized
  Fresnel), transmission with 1−F — the Fresnel factor cancels in each lobe's
  weight and "manifests in the relative proportion of reflected and
  transmitted rays" (pbrt-v4, docs/references/materials.md). Both lobes
  delta; TIR falls out as F = 1; transmission carries the radiance factor
  1/η² (cancels over closed enter/exit pairs). Its arrival forced the
  interface evolution the third occupant was for: `sample` gained the
  `uLobe` argument (the `BsdfLobe` axis's first consumer), and materials own
  their sidedness (the dielectric accepts back-face arrivals). The
  roulette-variance `etaScale` accumulator is deferred (design/05's
  reserved-lane note); verification: experiment 006.
