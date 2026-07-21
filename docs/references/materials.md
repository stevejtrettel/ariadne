# References — Materials / Scattering Models

Sources behind the material implementations in `src/materials`. Consulted for
the dielectric fast-follow (read 2026-07-17) and, for the rewrite's material
interface, a BSDF-interface conventions pass (read 2026-07-21, behind design/11).

- **BSDF interface conventions — pbrt-v4 vs Mitsuba 3** (read 2026-07-21,
  grounding design/11's `Material` split). Both production renderers separate
  the *sampling density* from the *scattering value* — the split design/11
  formalizes as scalar-measure vs spectral-value.
  - **pbrt-v4, "BSDF Representation"** — https://pbr-book.org/4ed/Reflection_Models/BSDF_Representation
    `BSDFSample` carries **`f` (SampledSpectrum) and `pdf` (Float) as separate
    fields** (plus `wi`, `flags` = diffuse/glossy/specular × reflection/
    transmission, `eta`); the caller forms `f·cos/pdf`. Three methods:
    `Sample_f` / `f` / `PDF`. Perfect-specular BxDFs return `f()` = `PDF()` = 0
    and `Sample_f` reports **pdf = 1** so `f/pdf` is the weight and the delta is
    never evaluated at infinity. Lobe choice (dielectric) is Fresnel-proportional
    (`pr = R`, `pt = T`).
  - **Mitsuba 3, BSDF interface** — https://mitsuba.readthedocs.io/en/stable/src/others/custom_plugin.html
    `sample()` returns `(BSDFSample, weight)` where the **weight is the combined
    throughput `f·cos/pdf`** (already divided); `eval()` and `pdf()` are
    *separate* methods returning `f` and the density. Delta BSDFs: `eval()` and
    `pdf()` return 0 and "should never be called."
  - **Where design/11 lands**: `evaluate → {f, pdf}` matches both (bundled);
    smooth `sample` keeps `f`+`pdf` separate (**pbrt-style**, MIS-friendly),
    delta `sample` collapses to a `weight` (both do). Two deliberate departures:
    (1) delta `evaluate` returns **`null`, not `0`** — categorical per Veach, so
    NEE is suppressed at specular vertices *by type*; (2) the sample's lobe tag
    is by **regularity** (`atom`/`curve`/`smooth`, the Lebesgue decomposition)
    rather than by *appearance* (diffuse/glossy/specular) — identical content for
    surface materials, but the *same* vocabulary reused for emitter/wavelength/
    media instances (doc 05 §3). The internal `mass`/`density` names are the
    measure-theory form of production's Fresnel-selection probability + pdf.

- **pbrt-v4, "Dielectric BSDF"** — https://pbr-book.org/4ed/Reflection_Models/Dielectric_BSDF
  The smooth dielectric contract our implementation mirrors: sample reflection
  vs transmission "proportional to the Fresnel reflectance R and the
  complementary transmittance 1−R," after which the Fresnel factor cancels in
  each lobe's weight — "all sampled rays end up making the same contribution,
  and the Fresnel factor manifests in the relative proportion of reflected and
  transmitted rays." Total internal reflection falls out of `Refract()`
  failing (F → 1); they note f32 rounding "inconsistencies can occasionally
  arise" at the boundary — our threshold-divergence class, named by prior art.
  The radiance transport factor: "L_o = L_i (η_o²/η_i²)"; in code
  `if (mode == TransportMode::Radiance) ft /= Sqr(etap)` — camera paths carry
  1/η² on transmission (and the reciprocal on exit, so the factors cancel over
  closed enter/exit pairs). The unpolarized Fresnel itself (also pbrt-v4,
  "Specular Reflection and Transmission"): with relative η = η_t/η_i and
  cosθ_t from Snell,
  r∥ = (η cosθ_i − cosθ_t)/(η cosθ_i + cosθ_t),
  r⊥ = (cosθ_i − η cosθ_t)/(cosθ_i + η cosθ_t),
  F = (r∥² + r⊥²)/2, with the incident side normalized by flipping η and
  cosθ_i when the ray arrives from inside.
