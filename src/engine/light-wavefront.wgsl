// The light wavefront's kernels (design/09, decision 6): an R1-shape light
// tracer — emission raygen appends one light path per slot, then a fused
// bounce kernel per depth (intersect, connect-to-camera with visibility ray
// and film splat, BSDF-sample, roulette, append), then the per-wave resolve.
// Structural twin of src/reference/light-tracer.ts, in the same decision
// order. No NEE, no MIS, and (design/09 Boundaries) no light-path
// microscope: these kernels write no trace.
//
// The film splat plane is the P7-chosen idiom (experiment 009 part B):
// fixed-point u32 atomicAdd at quantum scale 2¹⁶ — hardware add, no retry,
// bit-reproducible — drained into the float film once per wave by
// resolve_splats, which also bounds overflow to one wave's exposure.
// The BSDF-extension branches deliberately mirror wavefront-shade.wgsl's
// (as the CPU light tracer mirrors the integrator's); unifying them is the
// accretion audit's question, not this build's.

// The contended splat plane: width·height·3 quanta accumulators.
@group(0) @binding(4) var<storage, read_write> film_splat: array<atomic<u32>>;

// Quantum scale 2¹⁶ (experiment 009 part B: meanRel 2.5e-3 per wave on the
// replayed stream, 38× overflow headroom; the balanced point of the sweep).
const FILM_QUANTUM_SCALE: f32 = 65536.0;
// occluded()'s ignore sentinel: camera visibility rays ignore nothing — the
// pinhole is a point in free space; self-escape is the origin offset's job.
const NO_IGNORE: u32 = 0xffffffffu;

// Convert one weighted spectral splat to XYZ and add it to the splat plane
// in quanta — the film_add_contribution of the contended world.
fn film_splat_fixed(pixel_index: u32, lambdas: vec4f, weighted: vec4f) {
  var xyz = cie_at(lambdas.x) * weighted.x;
  xyz += cie_at(lambdas.y) * weighted.y;
  xyz += cie_at(lambdas.z) * weighted.z;
  xyz += cie_at(lambdas.w) * weighted.w;
  let base = pixel_index * 3u;
  atomicAdd(&film_splat[base], u32(round(xyz.x * FILM_QUANTUM_SCALE)));
  atomicAdd(&film_splat[base + 1u], u32(round(xyz.y * FILM_QUANTUM_SCALE)));
  atomicAdd(&film_splat[base + 2u], u32(round(xyz.z * FILM_QUANTUM_SCALE)));
}

// The per-wave resolve: drain quanta into the float film and zero the
// accumulators. One thread per pixel owns its three channels — no
// contention here; the wave's raygen already tallied the sample count.
@compute @workgroup_size(64)
fn resolve_splats(@builtin(global_invocation_id) gid: vec3u) {
  let pixel = gid.x;
  if (pixel >= uni.width * uni.height) {
    return;
  }
  let base = pixel * 3u;
  let qx = atomicExchange(&film_splat[base], 0u);
  let qy = atomicExchange(&film_splat[base + 1u], 0u);
  let qz = atomicExchange(&film_splat[base + 2u], 0u);
  let previous = film[pixel];
  film[pixel] = vec4f(
    previous.xyz + vec3f(f32(qx), f32(qy), f32(qz)) * (1.0 / FILM_QUANTUM_SCALE),
    previous.w,
  );
}

fn light_camera_connect(point: vec3f) -> CameraConnection {
  return camera_connect(
    uni.camera_position,
    uni.camera_forward,
    uni.camera_right,
    uni.camera_up,
    uni.focal_length,
    uni.film_width,
    uni.film_height,
    point,
    f32(uni.width),
    f32(uni.height),
  );
}

// Emission raygen: one thread per slot samples the emitter (the endpoint
// block's axes under their emission aliases — design/09 decision 1), splats
// the emission vertex's own camera connection, tallies the wave, and
// appends the walking record. Twin of the reference light tracer's
// pre-loop section.
@compute @workgroup_size(8, 8)
fn light_raygen_main(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= uni.width || gid.y >= uni.height) {
    return;
  }
  let px = gid.x;
  let py = gid.y;
  let slot = py * uni.width + px;
  let sample_index = uni.sample_base;
  let tracing = trace_active(slot, sample_index);

  // One wave = +1 spp everywhere (design/09 decision 3): the slot grid is
  // the pixel grid, so this thread owns film[slot]'s counter.
  let previous = film[slot];
  film[slot] = vec4f(previous.xyz, previous.w + 1.0);

  let wavelength_u = sample_value(px, py, sample_index, base_axis(SLOT_WAVELENGTH), uni.seed_mix);
  let lambdas = path_wavelengths(wavelength_u);
  let pdf_sum = wavelength_pdf_sum(wavelength_u);
  let inv_pdf_sum = 1.0 / pdf_sum;

  // Emission position: uniform by area (EmissionPosU/V = FilmX/Y).
  let eu = sample_value(px, py, sample_index, base_axis(SLOT_FILM_X), uni.seed_mix);
  let ev = sample_value(px, py, sample_index, base_axis(SLOT_FILM_Y), uni.seed_mix);
  let light = uni.light_index;
  let emission = sample_quad_area(
    prim_vec(light, 2u).xyz,
    prim_vec(light, 3u).xyz,
    prim_vec(light, 4u).xyz,
    prim_vec(light, 5u).xyz,
    eu,
    ev,
  );
  let h1 = prim_vec(light, 1u);
  let le = eval_spectrum4(u32(h1.x), u32(h1.y), lambdas);

  // The emission vertex itself connects (the camera sees the emitter):
  // splat₀ = Le · cosθ_v · V · W_e / (d² · p_A), Le one-sided. The splat
  // expression is unchanged; the extra locals record the connection's branch
  // for the microscope (design/07 amendment).
  let conn0 = light_camera_connect(emission.point);
  var conn0_status = LIGHT_CONN_INVALID;
  var conn0_contribution = vec4f(0.0);
  var conn0_cos_v = 0.0;
  var conn0_pixel = 0u;
  if (conn0.valid == 1u) {
    conn0_pixel = conn0.pixel_y * uni.width + conn0.pixel_x;
    conn0_cos_v = dot(emission.normal, conn0.to_camera);
    if (conn0_cos_v > 0.0) {
      let origin = propagator_offset_origin(emission.point, emission.normal);
      if (occluded(origin, uni.camera_position, NO_IGNORE)) {
        conn0_status = LIGHT_CONN_OCCLUDED;
      } else {
        let g = (conn0_cos_v * conn0.importance) /
          (conn0.distance * conn0.distance * emission.pdf_area);
        film_splat_fixed(conn0_pixel, lambdas, le * (g * inv_pdf_sum));
        conn0_status = LIGHT_CONN_DEPOSITED;
        conn0_contribution = le * g; // pre-λ-division, for the record
      }
    } else {
      conn0_status = LIGHT_CONN_COS_NEGATIVE;
    }
  }

  // Emission direction: cosine-weighted on the front hemisphere (the same
  // polar map Lambertian sampling uses); β₁ = Le · cosθ₀ / (p_A · p_ω),
  // the general bookkeeping.
  let du = sample_value(px, py, sample_index, base_axis(SLOT_LENS_U), uni.seed_mix);
  let dv = sample_value(px, py, sample_index, base_axis(SLOT_LENS_V), uni.seed_mix);
  let direction = lambertian_sample_direction(emission.normal, du, dv);
  let cos0 = dot(direction, emission.normal);
  // Record the header + splat₀ before the degenerate early-out, so the
  // decoded record always has its endpoint (the microscope's decode gate).
  if (tracing) {
    light_trace_header(
      lambdas, pdf_sum, emission.pdf_area, cos0, emission.point, emission.normal, direction,
    );
    light_trace_connection(
      5u, conn0_status, conn0.film_x, conn0.film_y, conn0.distance,
      conn0_pixel, conn0.cos_theta, conn0.importance, conn0_cos_v, conn0_contribution,
    );
  }
  if (cos0 <= 0.0) {
    return;
  }
  let pdf_direction = lambertian_pdf(cos0);
  let throughput = le * (cos0 / (emission.pdf_area * pdf_direction));
  queue_append(make_record(
    propagator_offset_origin(emission.point, emission.normal),
    0.0,
    direction,
    0u,
    false,
    throughput,
    slot,
    sample_index,
  ));
}

// The fused light bounce: intersect, connect this vertex to the camera
// (continuous materials only — `evaluate` is null for delta on the CPU;
// here the material branch is the same mark), extend by BSDF sampling,
// roulette, append the survivor. Twin of the reference light tracer's loop
// body, in its decision order.
@compute @workgroup_size(64)
fn light_bounce_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= queue_in_count) {
    return;
  }
  let rec = queue_load(i);
  let slot = rec_pixel(rec);
  let px = slot % uni.width;
  let py = slot / uni.width;
  let sample_index = rec_sample_index(rec);
  let bounce = rec_bounce(rec);
  let tracing = trace_active(slot, sample_index);
  let hit = intersect_scene(rec_position(rec), rec_direction(rec), 0.0);
  if (hit.t < 0.0) {
    if (tracing) {
      light_trace_miss(bounce);
    }
    return; // open sky: the light path leaves the scene
  }
  let throughput = rec_throughput(rec);
  let wo = -rec_direction(rec);

  let wavelength_u = sample_value(px, py, sample_index, base_axis(SLOT_WAVELENGTH), uni.seed_mix);
  let lambdas = path_wavelengths(wavelength_u);
  let inv_pdf_sum = 1.0 / wavelength_pdf_sum(wavelength_u);
  if (tracing) {
    light_trace_hit(bounce, hit.t, hit.prim, hit.second_triangle, hit.position, hit.normal);
  }

  let header0 = prim_vec(hit.prim, 0u);
  let material_kind = header0.y;

  // --- Connect to the camera. Delta vertices cannot connect; Lambertian's
  // evaluate() requires both cosines positive — the same two checks. The
  // splat expression is unchanged; the extra locals record the connection's
  // branch for the microscope (design/07 amendment).
  if (material_kind == MATERIAL_LAMBERTIAN && dot(wo, hit.normal) > 0.0) {
    let conn = light_camera_connect(hit.position);
    var conn_status = LIGHT_CONN_INVALID;
    var conn_contribution = vec4f(0.0);
    var conn_cos_v = 0.0;
    var conn_pixel = 0u;
    if (conn.valid == 1u) {
      conn_pixel = conn.pixel_y * uni.width + conn.pixel_x;
      conn_cos_v = dot(conn.to_camera, hit.normal);
      if (conn_cos_v > 0.0) {
        let origin = propagator_offset_origin(hit.position, hit.normal);
        if (occluded(origin, uni.camera_position, NO_IGNORE)) {
          conn_status = LIGHT_CONN_OCCLUDED;
        } else {
          let f = eval_spectrum4(u32(header0.z), u32(header0.w), lambdas) * (1.0 / PI);
          let g = (conn_cos_v * conn.importance) / (conn.distance * conn.distance);
          film_splat_fixed(conn_pixel, lambdas, throughput * f * (g * inv_pdf_sum));
          conn_status = LIGHT_CONN_DEPOSITED;
          conn_contribution = throughput * f * g; // pre-λ-division, for the record
        }
      } else {
        conn_status = LIGHT_CONN_COS_NEGATIVE;
      }
    }
    if (tracing) {
      light_trace_connection(
        light_trace_vertex_base(bounce) + 3u, conn_status,
        conn.film_x, conn.film_y, conn.distance,
        conn_pixel, conn.cos_theta, conn.importance, conn_cos_v, conn_contribution,
      );
    }
  }

  // --- Extend by BSDF sampling (mirrors wavefront-shade's branches; light
  // paths never MIS, so prev-pdf/prev-delta ride the record unused). At the
  // depth limit the wave stops before sampling an extension it could never
  // trace — the CPU samples one anyway (its record's final event is skipped
  // by the fork protocol, as for the camera path).
  if (bounce + 1u >= uni.max_depth) {
    return;
  }
  var next_direction: vec3f;
  var next_throughput: vec4f;
  if (material_kind == MATERIAL_LAMBERTIAN) {
    if (dot(wo, hit.normal) <= 0.0) {
      if (tracing) {
        light_trace_event_absorbed(bounce);
      }
      return; // back face: the CPU twin's sample() returns null
    }
    let bu = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_BSDF_U), uni.seed_mix);
    let bv = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_BSDF_V), uni.seed_mix);
    next_direction = lambertian_sample_direction(hit.normal, bu, bv);
    let cos_theta = dot(next_direction, hit.normal);
    if (cos_theta <= 0.0) {
      if (tracing) {
        light_trace_event_absorbed(bounce);
      }
      return;
    }
    let f = eval_spectrum4(u32(header0.z), u32(header0.w), lambdas) * (1.0 / PI);
    next_throughput = throughput * f * (cos_theta / lambertian_pdf(cos_theta));
    if (tracing) {
      light_trace_event_continuous(bounce, next_direction, lambertian_pdf(cos_theta));
    }
  } else if (material_kind == MATERIAL_MIRROR) {
    if (dot(wo, hit.normal) <= 0.0) {
      if (tracing) {
        light_trace_event_absorbed(bounce);
      }
      return;
    }
    next_throughput = throughput * eval_spectrum4(u32(header0.z), u32(header0.w), lambdas);
    next_direction = reflect_about(wo, hit.normal);
    if (tracing) {
      light_trace_event_delta(bounce, next_direction, LIGHT_LOBE_MIRROR, 0.0, 0.0);
    }
  } else {
    // Dielectric. Light paths ride the radiance-mode 1/η² unchanged: every
    // connectable vertex sits outside the closed sphere, so the factor has
    // telescoped to 1 by connection time (design/09, Boundaries).
    let cos_o = dot(wo, hit.normal);
    if (cos_o == 0.0) {
      if (tracing) {
        light_trace_event_absorbed(bounce);
      }
      return;
    }
    let u_lobe = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_BSDF_LOBE), uni.seed_mix);
    var n = hit.normal;
    var eta_rel = prim_vec(hit.prim, 1u).z;
    if (cos_o < 0.0) {
      n = -n;
      eta_rel = 1.0 / eta_rel;
    }
    let cos_i = abs(cos_o);
    let f_r = fresnel_dielectric(cos_i, eta_rel);
    let tint = eval_spectrum4(u32(header0.z), u32(header0.w), lambdas);
    if (u_lobe < f_r) {
      next_throughput = throughput * tint;
      next_direction = reflect_about(wo, n);
      if (tracing) {
        light_trace_event_delta(bounce, next_direction, LIGHT_LOBE_REFLECT, u_lobe, f_r);
      }
    } else {
      next_throughput = throughput * tint * (1.0 / (eta_rel * eta_rel));
      next_direction = refract_direction(wo, n, cos_i, eta_rel);
      if (tracing) {
        light_trace_event_delta(bounce, next_direction, LIGHT_LOBE_TRANSMIT, u_lobe, f_r);
      }
    }
  }
  if (tracing) {
    light_trace_throughput(bounce, next_throughput);
  }

  // --- Russian roulette: same start bounce, same clamp, same axis.
  if (bounce >= ROULETTE_START) {
    let q = clamp(max_lane(next_throughput), 0.05, 0.95);
    let u = sample_value(px, py, sample_index, bounce_axis(bounce, SLOT_ROULETTE), uni.seed_mix);
    if (u >= q) {
      if (tracing) {
        light_trace_roulette(bounce, q, u, false);
      }
      return;
    }
    if (tracing) {
      light_trace_roulette(bounce, q, u, true);
    }
    next_throughput *= 1.0 / q;
  }

  // Spawn on the side the new direction leaves through, as everywhere.
  var spawn_normal = hit.normal;
  if (dot(next_direction, hit.normal) < 0.0) {
    spawn_normal = -hit.normal;
  }
  queue_append(make_record(
    propagator_offset_origin(hit.position, spawn_normal),
    0.0,
    next_direction,
    bounce + 1u,
    false,
    next_throughput,
    slot,
    sample_index,
  ));
}
