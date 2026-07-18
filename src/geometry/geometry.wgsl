// WGSL twin of src/geometry (design/06 conventions: same names modulo case,
// same section order as primitives.ts; reviewable side by side). Tolerance
// twin — the CPU computes in f64; parity bounds measured by experiment 004.
//
// Miss convention: a GeometryHit with t < 0 (WGSL has no nullable returns).

// ---- primitives.ts twin -----------------------------------------------------

struct GeometryHit {
  t: f32,
  position: vec3f,
  normal: vec3f,
}

fn geometry_miss() -> GeometryHit {
  return GeometryHit(-1.0, vec3f(0.0), vec3f(0.0));
}

// Standard quadratic in t for |o + t·d − c|² = r², d unit. From-inside hits
// return the far root with the outward normal, as the CPU twin does.
fn intersect_sphere(
  center: vec3f,
  radius: f32,
  ray_origin: vec3f,
  ray_direction: vec3f,
  t_min: f32,
) -> GeometryHit {
  let oc = ray_origin - center;
  let b = dot(oc, ray_direction);
  let c = dot(oc, oc) - radius * radius;
  let discriminant = b * b - c;
  if (discriminant < 0.0) {
    return geometry_miss();
  }
  let sqrt_d = sqrt(discriminant);
  var t = -b - sqrt_d;
  if (t < t_min) {
    t = -b + sqrt_d;
  }
  if (t < t_min) {
    return geometry_miss();
  }
  let position = ray_origin + ray_direction * t;
  return GeometryHit(t, position, (position - center) * (1.0 / radius));
}

// Möller & Trumbore 1997, "Fast, Minimum Storage Ray/Triangle Intersection"
// (Journal of Graphics Tools 2(1)) — the standard barycentric formulation.
fn intersect_triangle(
  v0: vec3f,
  v1: vec3f,
  v2: vec3f,
  ray_origin: vec3f,
  ray_direction: vec3f,
  t_min: f32,
) -> GeometryHit {
  let e1 = v1 - v0;
  let e2 = v2 - v0;
  let p = cross(ray_direction, e2);
  let det = dot(e1, p);
  if (abs(det) < 1e-12) {
    return geometry_miss(); // parallel
  }
  let inv_det = 1.0 / det;
  let s = ray_origin - v0;
  let u = dot(s, p) * inv_det;
  if (u < 0.0 || u > 1.0) {
    return geometry_miss();
  }
  let q = cross(s, e1);
  let v = dot(ray_direction, q) * inv_det;
  if (v < 0.0 || u + v > 1.0) {
    return geometry_miss();
  }
  let t = dot(e2, q) * inv_det;
  if (t < t_min) {
    return geometry_miss();
  }
  return GeometryHit(t, ray_origin + ray_direction * t, normalize(cross(e1, e2)));
}

// A quad is two triangles — exact for the measured, non-planar Cornell quads.
// Winding defines the front face: n = (v1−v0) × (v2−v0).
fn intersect_quad(
  v0: vec3f,
  v1: vec3f,
  v2: vec3f,
  v3: vec3f,
  ray_origin: vec3f,
  ray_direction: vec3f,
  t_min: f32,
) -> GeometryHit {
  let first = intersect_triangle(v0, v1, v2, ray_origin, ray_direction, t_min);
  if (first.t >= 0.0) {
    return first;
  }
  return intersect_triangle(v0, v2, v3, ray_origin, ray_direction, t_min);
}

// Area of a quad (sum of its two triangles) — the light sampler's measure.
fn quad_area(v0: vec3f, v1: vec3f, v2: vec3f, v3: vec3f) -> f32 {
  let a1 = 0.5 * length(cross(v1 - v0, v2 - v0));
  let a2 = 0.5 * length(cross(v2 - v0, v3 - v0));
  return a1 + a2;
}
