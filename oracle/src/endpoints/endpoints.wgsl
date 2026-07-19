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

// ---- camera.ts twin (PinholeCamera.connect) ---------------------------------

struct CameraConnection {
  valid: u32,
  // Unit direction from the scene point toward the pinhole.
  to_camera: vec3f,
  distance: f32,
  pixel_x: u32,
  pixel_y: u32,
  // The continuous film coordinates the pixel was floored from — the
  // binning comparand (design/07 amendment).
  film_x: f32,
  film_y: f32,
  // cos θ between the connection and forward, at the pinhole.
  cos_theta: f32,
  // W_e = fl² / (A_film · cos³θ) — the film-average importance, a property
  // of the camera alone (design/09; the splat's 1/d² is the propagator's).
  importance: f32,
}

// The exact inverse of pinhole_ray_direction's forward map (ω → sx, sy →
// pixel), plus the importance. valid = 0 when the point is behind the
// camera or its film point falls outside the image. Note: the pixel floor
// is a binning decision on film_x/film_y — CPU (f64) and GPU (f32) can bin
// a splat into adjacent pixels when the film point lies within f32 noise of
// a pixel boundary (the threshold-divergence phenomenon, design/06 part 2).
fn camera_connect(
  camera_position: vec3f,
  forward: vec3f,
  right: vec3f,
  up_ortho: vec3f,
  focal_length: f32,
  film_width: f32,
  film_height: f32,
  point: vec3f,
  width: f32,
  height: f32,
) -> CameraConnection {
  var result: CameraConnection;
  result.valid = 0u;
  let span = point - camera_position;
  let distance = length(span);
  if (distance == 0.0) {
    return result;
  }
  let omega = span * (1.0 / distance); // unit, pinhole → point
  let cos_theta = dot(omega, forward);
  if (cos_theta <= 0.0) {
    return result;
  }
  let t = focal_length / cos_theta;
  let sx = (dot(omega, right) * t) / film_width;
  let sy = (dot(omega, up_ortho) * t) / film_height;
  let film_x = (sx + 0.5) * width;
  let film_y = (0.5 - sy) * height;
  if (film_x < 0.0 || film_x >= width || film_y < 0.0 || film_y >= height) {
    return result;
  }
  let a_film = film_width * film_height;
  result.valid = 1u;
  result.to_camera = -omega;
  result.distance = distance;
  result.pixel_x = u32(film_x); // floor: film_x ≥ 0 here, trunc = floor
  result.pixel_y = u32(film_y);
  result.film_x = film_x;
  result.film_y = film_y;
  result.cos_theta = cos_theta;
  result.importance =
    (focal_length * focal_length) / (a_film * cos_theta * cos_theta * cos_theta);
  return result;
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
