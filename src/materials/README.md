# src/materials — Scattering Models

What happens to light at a vertex; the propagator handles travel between
vertices. This is a domain module: pure mathematics, twinned in TypeScript
and WGSL. The single-interface derivation is in
[design/11](../../docs/design/11-single-interface-transport.md).

`BsdfContext` gives the known direction `wo` (toward the previous vertex),
geometric normal, wavelengths, and the operation: `radiance` or `power`.
Camera paths request radiance; light paths request forward power. There is
no implicit default. The operation changes the scattering coefficient, not
Snell's directions or the current Fresnel sampling probabilities.

A `BsdfSample` keeps scattering and sampling separate:

- Continuous: `scatteringDensity` is k = f |n·direction| relative to solid
  angle; `pdf` is the full sampling density in the same measure.
- Atomic (`delta`): `scatteringMass` is the mass of the scattering operation
  at the sampled direction; `probability` is the full probability of that
  atom. The lobe name and Fresnel comparands are separate diagnostic data.

`bsdfSampleWeight` computes k/pdf or mass/probability. No additional cosine
multiplies either ratio. `evaluate` evaluates only the continuous part,
returning its scattering density, sampling density, and conventional f.
Null at a delta material means no continuous component, not zero atomic
scattering. Null from `sample` is a termination outcome.

The three current occupants are:

- **Lambertian:** k = ρ cosθ/π and pdf = cosθ/π on the front hemisphere.
  Sampling reuses continuous evaluation. The multiplier is ρ in both modes.
- **Mirror:** scattering mass r and probability 1 at the reflected direction.
- **Smooth dielectric:** reflection mass tF in both modes; transmission mass
  t(1 − F)/η_walk² for radiance and t(1 − F) for power, where
  η_walk = n_next/n_previous along the constructed walk. Sampling masses
  are F and 1 − F. At total internal reflection only reflection is sampled.
  Equal indices give exactly zero reflection and a straight-through direction.
  Tint t multiplies both branches; this is not volume absorption or dispersion.

WGSL's `bsdf_sample`, `bsdf_evaluate`, and `bsdf_sample_weight` implement the
same contract. R0, the R1/R2 shading core, and the light kernel all call them.
The engine supplies the material tag, evaluated spectral values, and index;
the domain functions do not read scene buffers. WGSL uses a tagged struct
with inactive fields zeroed in place of TypeScript's union.

The permanent parity manifest in `mirror.ts` covers both operations, both
sides, rejection, TIR, and matched indices. CPU analytic tests independently
check power and radiance across one interface. The CPU-only
[mixed-material fixture](../../tests/materials/fixtures/mixed-material.ts)
checks proposal changes, duplicates, continuous overlap, shared mirror atoms,
and termination against analytic integrals. Its explicit atomic query relies
on a known reflection construction. General mixtures still need a production
atomic-query/identity contract; branded measure types also remain work in
design/10. The fixture does not add a production material or GPU tag.
