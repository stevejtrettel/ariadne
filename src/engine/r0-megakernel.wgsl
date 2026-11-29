// R0 — the megakernel instrument (design/03): the whole bounce loop in one
// kernel, no queues. Not a candidate architecture — the baseline-cost and
// first-light vehicle. Structurally twins the reference integrator
// (src/reference/integrator.ts): same estimator, same decision order, same
// propagator vocabulary, every stochastic decision from the same named axis —
// so CPU and GPU trace the same paths from the same SampleKey, diverging only
// in f32 arithmetic (design/06's structural-twin contract). Verified against
// the CPU twin by experiment 005.
//
// Assembled after the domain twins and scene-common.wgsl (which owns the
// uniforms, scene bindings, and shared scene helpers).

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
  // Path-microscope guard (design/07): recomputed here so trace_path keeps
  // its signature; one uniform branch when disabled.
  let tracing = trace_active(py * uni.width + px, sample_index);

  for (var bounce = 0u; bounce < uni.max_depth; bounce++) {
    let hit = intersect_scene(ray_origin, ray_direction, 0.0);
    if (hit.t < 0.0) {
      // open sky: no environment emission in the slice
      if (tracing) { trace_miss(bounce); }
      break;
    }
    if (tracing) {
      trace_hit(bounce, hit.t, hit.prim, hit.second_triangle, hit.position, hit.normal);
    }

    // --- Emissive hit: MIS against the light-sampling strategy, measure
    // conversion through the propagator's Jacobian.
    let wo = -ray_direction;
    let le = emitted(hit.prim, hit.normal, wo, lambdas);
    if (max_lane(le) > 0.0) {
      var weight = 1.0;
      var pdf_light_sa = 0.0;
      var pdf_light_valid = 0.0;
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
          pdf_light_sa = (1.0 / area) * propagator_area_to_solid_angle(conn.distance, cos_light);
          pdf_light_valid = 1.0;
          weight = power_heuristic(prev_bsdf_pdf, pdf_light_sa);
        }
      }
      radiance += throughput * le * weight;
      if (tracing) {
        trace_emissive(bounce, weight, pdf_light_sa, pdf_light_valid, throughput * le * weight);
      }
    }

    let header0 = prim_vec(hit.prim, 0u);
    let material_kind = header0.y;
    let material_spectrum = eval_spectrum4(u32(header0.z), u32(header0.w), lambdas);
    let bsdf_context = BsdfContext(wo, hit.normal, TRANSPORT_RADIANCE);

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
          let blocked = occluded(shadow_origin, light_sample.point, light);
          if (!blocked) {
            let le2 = emitted(light, light_sample.normal, -conn.arrival_direction, lambdas);
            let evaluation = bsdf_evaluate(material_kind, material_spectrum, bsdf_context, wi);
            let scattering_density = evaluation.scattering_density;
            let pdf_sa = light_sample.pdf_area * propagator_area_to_solid_angle(conn.distance, cos_light);
            // No competing BSDF-hit strategy at the final allowed hit.
            var weight = 1.0;
            if (bounce + 1u < uni.max_depth) {
              weight = power_heuristic(pdf_sa, evaluation.pdf);
            }
            radiance += throughput * scattering_density * le2 * (weight / pdf_sa);
            if (tracing) {
              trace_nee(bounce, light_sample.point, light_sample.pdf_area, cos_light,
                TRACE_NEE_VISIBLE, pdf_sa, weight, cos_surface,
                throughput * scattering_density * le2 * (weight / pdf_sa));
            }
          } else if (tracing) {
            trace_nee(bounce, light_sample.point, light_sample.pdf_area, cos_light,
              TRACE_NEE_BLOCKED, 0.0, 0.0, 0.0, vec4f(0.0));
          }
        } else if (tracing && cos_surface > 0.0) {
          // Behind the light's front face (the CPU's evaluate() succeeded).
          trace_nee(bounce, light_sample.point, light_sample.pdf_area, cos_light,
            TRACE_NEE_UNTESTED, 0.0, 0.0, 0.0, vec4f(0.0));
        }
      }
    }

    // --- Extend the path by BSDF sampling. Sidedness is each material's
    // decision (the dielectric accepts back-face arrivals).
    let u_lobe = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_BSDF_LOBE), uni.seed_mix);
    let bu = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_BSDF_U), uni.seed_mix);
    let bv = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_BSDF_V), uni.seed_mix);
    let scatter = bsdf_sample(material_kind, material_spectrum, prim_vec(hit.prim, 1u).z,
      bsdf_context, u_lobe, vec2f(bu, bv));
    if (!scatter.valid) {
      if (tracing) { trace_event_absorbed(bounce); }
      break;
    }
    throughput *= bsdf_sample_weight(scatter);
    ray_direction = scatter.direction;
    prev_was_delta = scatter.kind == BSDF_DELTA;
    prev_bsdf_pdf = scatter.pdf; // zero for atomic events
    if (tracing) {
      if (scatter.kind == BSDF_CONTINUOUS) {
        trace_event_continuous(bounce, scatter.direction, scatter.pdf);
      } else {
        trace_event_delta(bounce, scatter.direction, scatter.lobe, scatter.u_lobe, scatter.fresnel_f);
      }
    }
    if (tracing) { trace_throughput(bounce, throughput); }
    prev_vertex = hit.position;
    // Spawn on the side the new direction leaves through (transmission exits
    // the back face); reflection-side directions leave this unchanged.
    var spawn_normal = hit.normal;
    if (dot(ray_direction, hit.normal) < 0.0) {
      spawn_normal = -hit.normal;
    }
    ray_origin = propagator_offset_origin(hit.position, spawn_normal);

    // --- Russian roulette (unbiased: survival compensated in throughput).
    if (bounce >= ROULETTE_START) {
      let q = clamp(max_lane(throughput), 0.05, 0.95);
      let u = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_ROULETTE), uni.seed_mix);
      if (u >= q) {
        if (tracing) { trace_roulette(bounce, q, u, false); }
        break;
      }
      if (tracing) { trace_roulette(bounce, q, u, true); }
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
    if (trace_active(py * uni.width + px, sample_index)) {
      trace_header(lambdas, wavelength_pdf_sum(wavelength_u), jx, jy, direction);
    }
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
