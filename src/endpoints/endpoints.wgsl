// WGSL twin of src/endpoints (design/06 conventions). Tolerance twin (CPU
// computes in f64). The camera's orthonormal basis is precomputed host-side
// (as the CPU class does in its constructor) and passed in — raygen mirrors
// generateRay's per-pixel arithmetic only.

// ---- camera.ts twin (PinholeCamera.generateRay) -----------------------------

fn pinhole_ray_direction(
  forward: vec3f,
  right: vec3f,
  up_ortho: vec3f,
  focal_length: f32,
  film_width: f32,
  film_height: f32,
  px: f32,
  py: f32,
  width: f32,
  height: f32,
  jitter_x: f32,
  jitter_y: f32,
) -> vec3f {
  let sx = (px + jitter_x) / width - 0.5;
  let sy = 0.5 - (py + jitter_y) / height;
  return normalize(
    forward * focal_length + right * (sx * film_width) + up_ortho * (sy * film_height),
  );
}

// ---- quad-light.ts twin (sampleQuadArea) ------------------------------------

struct AreaSample {
  point: vec3f,
  normal: vec3f,
  pdf_area: f32,
}

// Uniform-by-area sample of a quad: pick a triangle proportionally to area,
// then a uniform point via the √-barycentric map. Density in area measure —
// the solid-angle conversion is the propagator's Jacobian, never computed
// here. Note: the triangle-selection branch is a stochastic decision on
// u1·total vs area1; CPU (f64) and GPU (f32) can pick different triangles
// when u1 lies within f32 noise of the boundary — the threshold-divergence
// phenomenon of design/06 part 2, bounded here to a measure-zero sliver.
fn sample_quad_area(v0: vec3f, v1: vec3f, v2: vec3f, v3: vec3f, u1_in: f32, u2: f32) -> AreaSample {
  let e1 = v1 - v0;
  let e2 = v2 - v0;
  let e3 = v3 - v0;
  let area1 = 0.5 * length(cross(e1, e2));
  let area2 = 0.5 * length(cross(e2, e3));
  let total = area1 + area2;
  var u1 = u1_in;
  var a = v0;
  var b = v1;
  var c = v2;
  if (u1 * total < area1) {
    u1 = (u1 * total) / area1;
  } else {
    u1 = (u1 * total - area1) / area2;
    b = v2;
    c = v3;
  }
  let su = sqrt(u1);
  let point = a * (1.0 - su) + b * (su * (1.0 - u2)) + c * (su * u2);
  let normal = normalize(cross(b - a, c - a));
  return AreaSample(point, normal, 1.0 / total);
}
