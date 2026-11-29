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
  if (eta_rel == 1.0) { return 0.0; }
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
  if (eta_rel == 1.0) { return -wo; }
  let sin2_t = (1.0 - cos_i * cos_i) / (eta_rel * eta_rel);
  let cos_t = sqrt(max(0.0, 1.0 - sin2_t));
  return -wo * (1.0 / eta_rel) + n * (cos_i / eta_rel - cos_t);
}

// ---- shared material contract (design/11) ---------------------------------
// Pure material arithmetic: callers supply spectral values, not scene buffers.
const MATERIAL_LAMBERTIAN: f32 = 0.0;
const MATERIAL_MIRROR: f32 = 1.0;
const MATERIAL_DIELECTRIC: f32 = 2.0;
const TRANSPORT_RADIANCE: u32 = 0u;
const TRANSPORT_POWER: u32 = 1u;
const BSDF_CONTINUOUS: u32 = 0u;
const BSDF_DELTA: u32 = 1u;
// Diagnostic codes shared with the existing camera/light transcript layouts.
const BSDF_LOBE_MIRROR: u32 = 1u;
const BSDF_LOBE_REFLECT: u32 = 2u;
const BSDF_LOBE_TRANSMIT: u32 = 3u;

struct BsdfContext {
  wo: vec3f, // toward previous vertex, away from the surface
  normal: vec3f,
  transport: u32,
}

struct BsdfEvaluation {
  valid: bool,
  f: vec4f,
  scattering_density: vec4f, // f * abs(n·wi), relative to solid angle
  pdf: f32,
}

struct BsdfSample {
  valid: bool,
  kind: u32,
  direction: vec3f,
  scattering_density: vec4f, // continuous case: already includes the cosine
  pdf: f32,
  scattering_mass: vec4f, // delta case: no angular density or extra cosine
  probability: f32,
  lobe: u32,
  u_lobe: f32,
  fresnel_f: f32,
}

fn bsdf_evaluate(material: f32, spectrum: vec4f, context: BsdfContext, wi: vec3f) -> BsdfEvaluation {
  var result: BsdfEvaluation;
  let cosine = dot(wi, context.normal);
  if (material != MATERIAL_LAMBERTIAN || dot(context.wo, context.normal) <= 0.0 || cosine <= 0.0) {
    return result;
  }
  result.valid = true;
  result.f = spectrum * (1.0 / 3.14159265358979323846);
  result.scattering_density = result.f * cosine;
  result.pdf = lambertian_pdf(cosine);
  return result;
}

fn bsdf_sample(
  material: f32, spectrum: vec4f, eta: f32, context: BsdfContext,
  u_lobe: f32, u: vec2f,
) -> BsdfSample {
  var result: BsdfSample;
  let cos_o = dot(context.wo, context.normal);
  if (material == MATERIAL_LAMBERTIAN) {
    result.direction = lambertian_sample_direction(context.normal, u.x, u.y);
    let evaluation = bsdf_evaluate(material, spectrum, context, result.direction);
    result.valid = evaluation.valid;
    result.kind = BSDF_CONTINUOUS;
    result.scattering_density = evaluation.scattering_density;
    result.pdf = evaluation.pdf;
    return result;
  }
  result.kind = BSDF_DELTA;
  if (material == MATERIAL_MIRROR) {
    if (cos_o <= 0.0) { return result; }
    result.valid = true;
    result.direction = reflect_about(context.wo, context.normal);
    result.scattering_mass = spectrum;
    result.probability = 1.0;
    result.lobe = BSDF_LOBE_MIRROR;
    return result;
  }
  if (material != MATERIAL_DIELECTRIC || cos_o == 0.0) { return result; }
  var n = context.normal;
  var eta_walk = eta; // n_next/n_previous along the constructed walk
  if (cos_o < 0.0) {
    n = -n;
    eta_walk = 1.0 / eta_walk;
  }
  let cos_i = abs(cos_o);
  let f_r = fresnel_dielectric(cos_i, eta_walk);
  result.valid = true;
  result.u_lobe = u_lobe;
  result.fresnel_f = f_r;
  if (u_lobe < f_r) {
    result.direction = reflect_about(context.wo, n);
    result.scattering_mass = spectrum * f_r;
    result.probability = f_r;
    result.lobe = BSDF_LOBE_REFLECT;
  } else {
    result.direction = refract_direction(context.wo, n, cos_i, eta_walk);
    var mass = 1.0 - f_r;
    if (context.transport == TRANSPORT_RADIANCE) {
      mass /= eta_walk * eta_walk;
    }
    result.scattering_mass = spectrum * mass;
    result.probability = 1.0 - f_r;
    result.lobe = BSDF_LOBE_TRANSMIT;
  }
  return result;
}

// dK/dP; caller has checked sample.valid. Inactive fields are never divided.
fn bsdf_sample_weight(sample: BsdfSample) -> vec4f {
  if (sample.kind == BSDF_CONTINUOUS) {
    return sample.scattering_density * (1.0 / sample.pdf);
  }
  return sample.scattering_mass * (1.0 / sample.probability);
}
