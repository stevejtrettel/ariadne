// Shared scene access for the R-ladder kernels (R0 megakernel, R1/R2
// wavefront stages): uniforms, packed-scene decoding, scene-level
// intersection and visibility, spectral evaluation against the packed
// tables, and emitted radiance. Layout contracts in scene-pack.ts.
//
// Bindings: @group(0) 0 = uniforms, 1 = primitives, 2 = film. Spectral
// tables at @group(1) (spectral.wgsl); queues, where present, at @group(2)
// (record-layout.ts).

struct Uniforms {
  camera_position: vec3f,
  _pad0: f32,
  camera_forward: vec3f,
  focal_length: f32,
  camera_right: vec3f,
  film_width: f32,
  camera_up: vec3f,
  film_height: f32,
  width: u32,
  height: u32,
  sample_base: u32,
  sample_count: u32,
  seed_mix: u32,
  max_depth: u32,
  prim_count: u32,
  light_index: u32,
}

@group(0) @binding(0) var<uniform> uni: Uniforms;
@group(0) @binding(1) var<storage, read> prims: array<vec4f>;
// Film: (X, Y, Z, sampleCount) per pixel. In the unidirectional slice every
// in-flight path owns its pixel — plain read-add-store, no contention
// (docs/overview/02).
@group(0) @binding(2) var<storage, read_write> film: array<vec4f>;

const PRIM_STRIDE: u32 = 6u;
const PRIM_KIND_SPHERE: f32 = 0.0;
const MATERIAL_LAMBERTIAN: f32 = 0.0;
const MATERIAL_MIRROR: f32 = 1.0;
const MATERIAL_DIELECTRIC: f32 = 2.0;
const ROULETTE_START: u32 = 3u;
const PI: f32 = 3.14159265358979323846;

fn prim_vec(i: u32, j: u32) -> vec4f {
  return prims[i * PRIM_STRIDE + j];
}

fn intersect_prim(i: u32, origin: vec3f, direction: vec3f, t_min: f32) -> GeometryHit {
  if (prim_vec(i, 0u).x == PRIM_KIND_SPHERE) {
    let g = prim_vec(i, 2u);
    return intersect_sphere(g.xyz, g.w, origin, direction, t_min);
  }
  return intersect_quad(
    prim_vec(i, 2u).xyz,
    prim_vec(i, 3u).xyz,
    prim_vec(i, 4u).xyz,
    prim_vec(i, 5u).xyz,
    origin,
    direction,
    t_min,
  );
}

struct SceneHit {
  t: f32,
  position: vec3f,
  normal: vec3f,
  prim: u32,
  // 1 when a quad hit landed on its second triangle — carried so that R2's
  // shade stage can reconstruct the correct normal of a non-planar quad from
  // (prim, t) alone (the measured Cornell quads are not planar).
  second_triangle: u32,
}

fn intersect_scene(origin: vec3f, direction: vec3f, t_min: f32) -> SceneHit {
  var best = SceneHit(-1.0, vec3f(0.0), vec3f(0.0), 0u, 0u);
  for (var i = 0u; i < uni.prim_count; i++) {
    let hit = intersect_prim(i, origin, direction, t_min);
    if (hit.t >= 0.0 && (best.t < 0.0 || hit.t < best.t)) {
      var second = 0u;
      if (prim_vec(i, 0u).x != PRIM_KIND_SPHERE) {
        // Which triangle: re-test the first (the quad intersector's order).
        let first = intersect_triangle(
          prim_vec(i, 2u).xyz,
          prim_vec(i, 3u).xyz,
          prim_vec(i, 4u).xyz,
          origin,
          direction,
          t_min,
        );
        if (first.t < 0.0) {
          second = 1u;
        }
      }
      best = SceneHit(hit.t, hit.position, hit.normal, i, second);
    }
  }
  return best;
}

// Geometric normal reconstructed from (prim, point, triangle bit) — the
// recoverability rule at work (design/05: hit records carry t and identity,
// never positions or normals).
fn prim_normal(i: u32, point: vec3f, second_triangle: u32) -> vec3f {
  if (prim_vec(i, 0u).x == PRIM_KIND_SPHERE) {
    let g = prim_vec(i, 2u);
    return (point - g.xyz) * (1.0 / g.w);
  }
  let v0 = prim_vec(i, 2u).xyz;
  let v2 = prim_vec(i, 4u).xyz;
  if (second_triangle == 1u) {
    return normalize(cross(v2 - v0, prim_vec(i, 5u).xyz - v0));
  }
  return normalize(cross(prim_vec(i, 3u).xyz - v0, v2 - v0));
}

fn occluded(from_point: vec3f, to_point: vec3f, ignore: u32) -> bool {
  let span = to_point - from_point;
  let distance = length(span);
  let direction = span * (1.0 / distance);
  for (var i = 0u; i < uni.prim_count; i++) {
    if (i == ignore) {
      continue;
    }
    let hit = intersect_prim(i, from_point, direction, ORIGIN_EPSILON);
    if (hit.t >= 0.0 && hit.t < distance - ORIGIN_EPSILON) {
      return true;
    }
  }
  return false;
}

fn eval_spectrum4(offset: u32, count: u32, lambdas: vec4f) -> vec4f {
  return vec4f(
    spectrum_at(lambdas.x, offset, count),
    spectrum_at(lambdas.y, offset, count),
    spectrum_at(lambdas.z, offset, count),
    spectrum_at(lambdas.w, offset, count),
  );
}

// Emitted radiance toward `toward` (front face only — one-sided emitter).
fn emitted(prim: u32, normal: vec3f, toward: vec3f, lambdas: vec4f) -> vec4f {
  let h1 = prim_vec(prim, 1u);
  if (h1.y == 0.0 || dot(normal, toward) <= 0.0) {
    return vec4f(0.0);
  }
  return eval_spectrum4(u32(h1.x), u32(h1.y), lambdas);
}

fn max_lane(v: vec4f) -> f32 {
  return max(max(v.x, v.y), max(v.z, v.w));
}

// Convert one weighted spectral contribution to XYZ and add it to the film.
fn film_add_contribution(pixel_index: u32, lambdas: vec4f, weighted: vec4f) {
  var xyz = cie_at(lambdas.x) * weighted.x;
  xyz += cie_at(lambdas.y) * weighted.y;
  xyz += cie_at(lambdas.z) * weighted.z;
  xyz += cie_at(lambdas.w) * weighted.w;
  let previous = film[pixel_index];
  film[pixel_index] = vec4f(previous.xyz + xyz, previous.w);
}
