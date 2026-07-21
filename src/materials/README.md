# materials/

**Bucket:** Is — Light field · **Status:** built (Stage 2)

Chart-local scattering, specified as the trichotomy-complete `DecomposedMeasure`
(from `measure/`) on outgoing directions — atoms (mirror, dielectric lobes),
curves (ideal fibre; a present-but-empty slot), absolutely-continuous (diffuse).
Materials work **purely in `LocalDir`** (z = normal) and never see ambient
coordinates. Delta-ness is the *computed fact* "`density ≡ null`," not a
hand-set flag.

The layering (design/11 §4): the material presents the scalar scattering
*measure* (masses, densities) and attaches the *spectral value* (`f` / `weight`)
beside it — `sample`/`evaluate` are thin compositions of `measure()` with that
value. This matches production (pbrt-v4's separate `f`/`pdf`, Mitsuba 3's
`bs.pdf` + weight) with two deliberate departures: `evaluate → null` for a delta
(categorical, not `0`), and the lobe tag by *regularity* (atom/curve/smooth) not
appearance.

`TransportMode = 'from-camera' | 'from-light'` — by subpath origin (design/11
§7), the definition of radiance-vs-importance unfolded. The dielectric's
transmit weight carries the refraction η² asymmetry: `from-light` ×ηrel²,
`from-camera` ×1/ηrel²; reflection is origin-independent.

## Contents

- `material.ts` — the `Material` interface, `TransportMode`, `BsdfAxes`,
  `BsdfSample`, and `reflectLocal` (the shared local-frame reflection).
- `diffuse.ts` — Lambertian: AC part with density cosθ/π, value f = ρ/π.
- `mirror.ts` — one atom at reflect(wo), mass 1, value = reflectance.
- `dielectric.ts` — two atoms (masses F, 1−F), Fresnel + Snell in the local
  frame, TIR as F = 1, the `TransportMode` η² transmit branch; `fresnelDielectric`
  exported for the witnesses.
- `index.ts` — public surface.

Verified: witnesses (`tests/materials/`) pin the reflection law, Snell, Fresnel,
the trichotomy marks, and the η² formula on an atypical path; the referee tier
(`tests/verify/materials-referee`) runs the generic measure referee (χ² of the
diffuse sampler vs cosθ/π, lobe-selection frequency vs Fresnel, mass
normalization) and the material energy referee (white furnace).

Refs: design/11, doc 02 §6, doc 05, references/materials.md. WGSL twin lands at
the engine stage (doc 04 §2).
