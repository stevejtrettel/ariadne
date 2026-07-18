# References — Materials / Scattering Models

Sources behind the material implementations in `src/materials`. Consulted for
the dielectric fast-follow (read 2026-07-17).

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
