// The wavefront shading core, shared by R1's fused bounce kernel and R2's
// shade stage: given a live path record and its scene hit, add this bounce's
// film contributions and append the survivor to the output queue. Mirrors
// the reference integrator's decision order exactly (the structural-twin
// contract), with one documented approximation: the record's position is the
// *offset* spawn origin, so the emissive-MIS measure conversion uses a
// distance long by the W-B offset (~4e-3 at Cornell scale, design/08) — a
// ~1e-5-class relative effect (design/05: position doubles as
// previous-vertex context; the transcript comparator carries the loosened
// scale).
//
// Wavelengths, their pdf sum, and all sample values are recomputed from path
// identity — the record carries zero spectral and zero sampler bytes
// (design/04, design/05).

fn shade_and_extend(rec: PathRecord, hit: SceneHit) {
  let pixel = rec_pixel(rec);
  let px = pixel % uni.width;
  let py = pixel / uni.width;
  let sample_index = rec_sample_index(rec);
  let bounce = rec_bounce(rec);
  let prev_was_delta = rec_prev_was_delta(rec);
  let prev_pdf = rec_prev_pdf(rec);
  let throughput = rec_throughput(rec);
  let wo = -rec_direction(rec);
  // Path-microscope guard (design/07): at most one live record matches.
  let tracing = trace_active(pixel, sample_index);
  if (tracing) {
    trace_hit(bounce, hit.t, hit.prim, hit.second_triangle, hit.position, hit.normal);
  }

  let wavelength_u = sample_value(px, py, sample_index, base_axis(SLOT_WAVELENGTH), uni.seed_mix);
  let lambdas = path_wavelengths(wavelength_u);
  let inv_pdf_sum = 1.0 / wavelength_pdf_sum(wavelength_u);

  var contribution = vec4f(0.0);

  // --- Emissive hit: MIS against the light-sampling strategy.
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
      let conn = propagator_connect(rec_position(rec), hit.position);
      if (conn.valid == 1u) {
        let cos_light = dot(hit.normal, wo);
        pdf_light_sa = (1.0 / area) * propagator_area_to_solid_angle(conn.distance, cos_light);
        pdf_light_valid = 1.0;
        weight = power_heuristic(prev_pdf, pdf_light_sa);
      }
    }
    contribution += throughput * le * weight;
    if (tracing) {
      trace_emissive(bounce, weight, pdf_light_sa, pdf_light_valid, throughput * le * weight);
    }
  }

  let header0 = prim_vec(hit.prim, 0u);
  let material_kind = header0.y;
  let material_spectrum = eval_spectrum4(u32(header0.z), u32(header0.w), lambdas);
  let bsdf_context = BsdfContext(wo, hit.normal, TRANSPORT_RADIANCE);

  // --- Next event estimation (continuous materials only).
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
          contribution += throughput * scattering_density * le2 * (weight / pdf_sa);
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
        // Behind the light's front face: the CPU records this attempt too
        // (its evaluate() succeeded); rejected before the visibility test.
        trace_nee(bounce, light_sample.point, light_sample.pdf_area, cos_light,
          TRACE_NEE_UNTESTED, 0.0, 0.0, 0.0, vec4f(0.0));
      }
    }
  }

  if (max_lane(contribution) > 0.0) {
    film_add_contribution(pixel, lambdas, contribution * inv_pdf_sum);
  }

  // --- Extend the path by BSDF sampling; survivors ride the output queue.
  if (bounce + 1u >= uni.max_depth) {
    return;
  }
  let u_lobe = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_BSDF_LOBE), uni.seed_mix);
  let bu = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_BSDF_U), uni.seed_mix);
  let bv = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_BSDF_V), uni.seed_mix);
  let scatter = bsdf_sample(material_kind, material_spectrum, prim_vec(hit.prim, 1u).z,
    bsdf_context, u_lobe, vec2f(bu, bv));
  if (!scatter.valid) {
    if (tracing) { trace_event_absorbed(bounce); }
    return;
  }
  let next_direction = scatter.direction;
  var next_throughput = throughput * bsdf_sample_weight(scatter);
  let next_prev_delta = scatter.kind == BSDF_DELTA;
  let next_prev_pdf = scatter.pdf; // zero for atomic events
  if (tracing) {
    if (scatter.kind == BSDF_CONTINUOUS) {
      trace_event_continuous(bounce, scatter.direction, scatter.pdf);
    } else {
      trace_event_delta(bounce, scatter.direction, scatter.lobe, scatter.u_lobe, scatter.fresnel_f);
    }
  }
  if (tracing) { trace_throughput(bounce, next_throughput); }

  // --- Russian roulette (unbiased: survival compensated in throughput).
  if (bounce >= ROULETTE_START) {
    let q = clamp(max_lane(next_throughput), 0.05, 0.95);
    let u = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_ROULETTE), uni.seed_mix);
    if (u >= q) {
      if (tracing) { trace_roulette(bounce, q, u, false); }
      return;
    }
    if (tracing) { trace_roulette(bounce, q, u, true); }
    next_throughput *= 1.0 / q;
  }

  // Spawn on the side the new direction leaves through (transmission exits
  // the back face); reflection-side directions leave this unchanged.
  var spawn_normal = hit.normal;
  if (dot(next_direction, hit.normal) < 0.0) {
    spawn_normal = -hit.normal;
  }
  queue_append(make_record(
    propagator_offset_origin(hit.position, spawn_normal),
    next_prev_pdf,
    next_direction,
    bounce + 1u,
    next_prev_delta,
    next_throughput,
    pixel,
    sample_index,
  ));
}
