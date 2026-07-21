// WGSL twin of src/materials (design/06 conventions). Tolerance twin (CPU
// computes in f64). The delta-marking invariant crosses the bridge as data,
// not types: kernels branch on a material-kind tag where the CPU branches on
// the tagged union — same categorical distinction, engine representation
// (design/05's PREV_WAS_DELTA flag is its record-side form).

// ---- vec.ts twin (the one non-builtin) --------------------------------------

// Duff, Burgess, Christensen, Hery, Kensler, Liani, Villemin, "Building an
// Orthonormal Basis, Revisited", JCGT 2017.
// https://jcgt.org/published/0006/01/01/
struct Basis {
  t: vec3f,
  b: vec3f,
}

fn orthonormal_basis(n: vec3f) -> Basis {
  var s = 1.0;
  if (n.z < 0.0) {
    s = -1.0;
  }
  let a = -1.0 / (s + n.z);
  let b = n.x * n.y * a;
  return Basis(
    vec3f(1.0 + s * n.x * n.x * a, s * b, -s * n.x),
    vec3f(b, s + n.y * n.y * a, -n.y),
  );
}

// Mirror reflection of w about unit normal n (w pointing away from the
// surface). The CPU twin's formula — note this is not WGSL's builtin
// reflect(), whose incident-vector convention differs by sign.
fn reflect_about(w: vec3f, n: vec3f) -> vec3f {
  return n * (2.0 * dot(w, n)) - w;
}

// ---- bsdf.ts twin -----------------------------------------------------------

// Cosine-weighted hemisphere direction about `normal` from (u1, u2):
// r = √u₁, φ = 2πu₂ — pdf = cosθ/π. Mirrors Lambertian.sample's arithmetic.
fn lambertian_sample_direction(normal: vec3f, u1: f32, u2: f32) -> vec3f {
  let r = sqrt(u1);
  let phi = 2.0 * 3.14159265358979323846 * u2;
  let basis = orthonormal_basis(normal);
  return basis.t * (r * cos(phi)) + basis.b * (r * sin(phi)) + normal * sqrt(max(0.0, 1.0 - u1));
}

fn lambertian_pdf(cos_theta: f32) -> f32 {
  return cos_theta / 3.14159265358979323846;
}

// MIS: the power heuristic with β = 2 (Veach 1997; the pbrt/Laine default).
fn power_heuristic(pdf_a: f32, pdf_b: f32) -> f32 {
  return (pdf_a * pdf_a) / (pdf_a * pdf_a + pdf_b * pdf_b);
}

// ---- dielectric twins (bsdf.ts: fresnelDielectric / refractDirection) ------

// Unpolarized Fresnel reflectance for a smooth dielectric. cos_i ≥ 0 on the
// incident side; eta_rel = η_transmitted/η_incident. Returns 1 under total
// internal reflection. (pbrt-v4 — docs/references/materials.md.)
fn fresnel_dielectric(cos_i: f32, eta_rel: f32) -> f32 {
  let sin2_t = (1.0 - cos_i * cos_i) / (eta_rel * eta_rel);
  if (sin2_t >= 1.0) {
    return 1.0;
  }
  let cos_t = sqrt(1.0 - sin2_t);
  let r_parl = (eta_rel * cos_i - cos_t) / (eta_rel * cos_i + cos_t);
  let r_perp = (cos_i - eta_rel * cos_t) / (cos_i + eta_rel * cos_t);
  return (r_parl * r_parl + r_perp * r_perp) * 0.5;
}

// Refracted direction via Snell's law; n faces the incident side and the
// caller guarantees no total internal reflection.
fn refract_direction(wo: vec3f, n: vec3f, cos_i: f32, eta_rel: f32) -> vec3f {
  let sin2_t = (1.0 - cos_i * cos_i) / (eta_rel * eta_rel);
  let cos_t = sqrt(max(0.0, 1.0 - sin2_t));
  return -wo * (1.0 / eta_rel) + n * (cos_i / eta_rel - cos_t);
}
