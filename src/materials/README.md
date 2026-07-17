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
  assigned fictional continuous densities (docs/overview/03).
- `evaluate` returns null on delta materials: a delta BSDF can be sampled,
  never evaluated, and the type system says so. This null is what
  automatically suppresses NEE at specular vertices in any integrator.

Named fast-follow (milestone-1 scene plan): the non-dispersive dielectric —
Fresnel, refraction, TIR — which pressure-tests this interface as its third
occupant and decides the `etaScale` claim on the hot record's reserved lane
(design/05).
