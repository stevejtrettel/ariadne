// R0 — the megakernel instrument (design/03): the whole bounce loop in one
// kernel, no queues. Not a candidate architecture — the baseline-cost and
// first-light vehicle. Structurally twins the reference integrator
// (src/reference/integrator.ts): same estimator, same decision order, same
// propagator vocabulary, every stochastic decision from the same named axis —
// so CPU and GPU trace the same paths from the same SampleKey, diverging only
// in f32 arithmetic (design/06's structural-twin contract).
//
// Assembled after: sampling.wgsl, spectral.wgsl, geometry.wgsl,
// propagator.wgsl, materials.wgsl, endpoints.wgsl. Scene buffers follow
// scene-pack.ts's layout contracts; spectral tables bind at @group(1) as
// spectral.wgsl declares.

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
// Film: (X, Y, Z, sampleCount) per pixel. One thread owns one pixel — plain
// read-add-store, no contention (docs/overview/02).
@group(0) @binding(2) var<storage, read_write> film: array<vec4f>;

const PRIM_STRIDE: u32 = 6u;
const PRIM_KIND_SPHERE: f32 = 0.0;
const MATERIAL_LAMBERTIAN: f32 = 0.0;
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
}

fn intersect_scene(origin: vec3f, direction: vec3f, t_min: f32) -> SceneHit {
  var best = SceneHit(-1.0, vec3f(0.0), vec3f(0.0), 0u);
  for (var i = 0u; i < uni.prim_count; i++) {
    let hit = intersect_prim(i, origin, direction, t_min);
    if (hit.t >= 0.0 && (best.t < 0.0 || hit.t < best.t)) {
      best = SceneHit(hit.t, hit.position, hit.normal, i);
    }
  }
  return best;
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

fn trace_path(px: u32, py: u32, sample_index: u32, dir0: vec3f, lambdas: vec4f) -> vec4f {
  var radiance = vec4f(0.0);
  var throughput = vec4f(1.0);
  var ray_origin = uni.camera_position;
  var ray_direction = dir0;
  // The pinhole camera is a delta endpoint: the first emissive hit is
  // unweighted, exactly like a hit after a specular bounce.
  var prev_was_delta = true;
  var prev_bsdf_pdf = 0.0;
  var prev_vertex = uni.camera_position;

  for (var bounce = 0u; bounce < uni.max_depth; bounce++) {
    let hit = intersect_scene(ray_origin, ray_direction, ORIGIN_EPSILON);
    if (hit.t < 0.0) {
      break; // open sky: no environment emission in the slice
    }

    // --- Emissive hit: MIS against the light-sampling strategy, measure
    // conversion through the propagator's Jacobian.
    let wo = -ray_direction;
    let le = emitted(hit.prim, hit.normal, wo, lambdas);
    if (max_lane(le) > 0.0) {
      var weight = 1.0;
      if (!prev_was_delta) {
        let area = quad_area(
          prim_vec(hit.prim, 2u).xyz,
          prim_vec(hit.prim, 3u).xyz,
          prim_vec(hit.prim, 4u).xyz,
          prim_vec(hit.prim, 5u).xyz,
        );
        let conn = propagator_connect(prev_vertex, hit.position);
        if (conn.valid == 1u) {
          let cos_light = dot(hit.normal, wo);
          let pdf_light_sa = (1.0 / area) * propagator_area_to_solid_angle(conn.distance, cos_light);
          weight = power_heuristic(prev_bsdf_pdf, pdf_light_sa);
        }
      }
      radiance += throughput * le * weight;
    }

    let header0 = prim_vec(hit.prim, 0u);
    let material_kind = header0.y;

    // --- Next event estimation (continuous materials only — the delta mark
    // crossing the bridge as data).
    if (material_kind == MATERIAL_LAMBERTIAN && dot(wo, hit.normal) > 0.0) {
      let lu = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_LIGHT_U), uni.seed_mix);
      let lv = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_LIGHT_V), uni.seed_mix);
      let light = uni.light_index;
      let light_sample = sample_quad_area(
        prim_vec(light, 2u).xyz,
        prim_vec(light, 3u).xyz,
        prim_vec(light, 4u).xyz,
        prim_vec(light, 5u).xyz,
        lu,
        lv,
      );
      let conn = propagator_connect(hit.position, light_sample.point);
      if (conn.valid == 1u) {
        let wi = conn.direction;
        let cos_light = dot(light_sample.normal, -conn.arrival_direction);
        let cos_surface = dot(wi, hit.normal);
        if (cos_light > 0.0 && cos_surface > 0.0) {
          let shadow_origin = propagator_offset_origin(hit.position, hit.normal);
          if (!occluded(shadow_origin, light_sample.point, light)) {
            let le2 = emitted(light, light_sample.normal, -conn.arrival_direction, lambdas);
            let f = eval_spectrum4(u32(header0.z), u32(header0.w), lambdas) * (1.0 / PI);
            let pdf_sa = light_sample.pdf_area * propagator_area_to_solid_angle(conn.distance, cos_light);
            let weight = power_heuristic(pdf_sa, lambertian_pdf(cos_surface));
            radiance += throughput * f * le2 * (weight * cos_surface / pdf_sa);
          }
        }
      }
    }

    // --- Extend the path by BSDF sampling.
    if (dot(wo, hit.normal) <= 0.0) {
      break; // back face: the CPU twin's sample() returns null
    }
    if (material_kind == MATERIAL_LAMBERTIAN) {
      let bu = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_BSDF_U), uni.seed_mix);
      let bv = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_BSDF_V), uni.seed_mix);
      let direction = lambertian_sample_direction(hit.normal, bu, bv);
      let cos_theta = dot(direction, hit.normal);
      if (cos_theta <= 0.0) {
        break;
      }
      let f = eval_spectrum4(u32(header0.z), u32(header0.w), lambdas) * (1.0 / PI);
      let pdf = lambertian_pdf(cos_theta);
      throughput *= f * (cos_theta / pdf);
      prev_was_delta = false;
      prev_bsdf_pdf = pdf;
      ray_direction = direction;
    } else {
      // Mirror: a delta event — weight, no density.
      throughput *= eval_spectrum4(u32(header0.z), u32(header0.w), lambdas);
      prev_was_delta = true;
      prev_bsdf_pdf = 0.0;
      ray_direction = reflect_about(wo, hit.normal);
    }
    prev_vertex = hit.position;
    ray_origin = propagator_offset_origin(hit.position, hit.normal);

    // --- Russian roulette (unbiased: survival compensated in throughput).
    if (bounce >= ROULETTE_START) {
      let q = clamp(max_lane(throughput), 0.05, 0.95);
      if (sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_ROULETTE), uni.seed_mix) >= q) {
        break;
      }
      throughput *= 1.0 / q;
    }
  }

  return radiance;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= uni.width || gid.y >= uni.height) {
    return;
  }
  let px = gid.x;
  let py = gid.y;

  var accum = vec3f(0.0);
  for (var s = 0u; s < uni.sample_count; s++) {
    let sample_index = uni.sample_base + s;
    let jx = sample_value(px, py, sample_index, base_axis(SLOT_FILM_X), uni.seed_mix);
    let jy = sample_value(px, py, sample_index, base_axis(SLOT_FILM_Y), uni.seed_mix);
    let wavelength_u = sample_value(px, py, sample_index, base_axis(SLOT_WAVELENGTH), uni.seed_mix);
    let lambdas = path_wavelengths(wavelength_u);
    let direction = pinhole_ray_direction(
      uni.camera_forward,
      uni.camera_right,
      uni.camera_up,
      uni.focal_length,
      uni.film_width,
      uni.film_height,
      f32(px),
      f32(py),
      f32(uni.width),
      f32(uni.height),
      jx,
      jy,
    );
    let radiance = trace_path(px, py, sample_index, direction, lambdas);
    // The spectral estimator's wavelength division (design/04), through the
    // distribution seam.
    let weighted = radiance * (1.0 / wavelength_pdf_sum(wavelength_u));
    accum += cie_at(lambdas.x) * weighted.x;
    accum += cie_at(lambdas.y) * weighted.y;
    accum += cie_at(lambdas.z) * weighted.z;
    accum += cie_at(lambdas.w) * weighted.w;
  }

  let index = py * uni.width + px;
  let previous = film[index];
  film[index] = vec4f(previous.xyz + accum, previous.w + f32(uni.sample_count));
}
