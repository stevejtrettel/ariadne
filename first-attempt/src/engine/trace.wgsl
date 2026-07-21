// Path-microscope trace writes (design/07). Assembled after scene-common
// (needs `uni`) and after the emitted trace-layout constants. The buffer is
// bound at @group(0) @binding(3) in every R-ladder pipeline; the host
// poisons it before a traced dispatch and reads it back after.
//
// Discipline (trace-layout.ts is the layout authority — its lane table and
// this file must agree; the phase-C gate verifies the pair end to end):
//   - every helper is called only under trace_active(), so the disabled cost
//     is one uniform branch per thread;
//   - each vec4 is written whole, by exactly one helper, on one code path —
//     no read-modify-write, so poison survives wherever nothing fired.

@group(0) @binding(3) var<storage, read_write> trace: array<vec4f>;

/** Is this thread's (pixel, sample) the microscope's target? */
fn trace_active(pixel: u32, sample_index: u32) -> bool {
  return (uni.debug_flags & 1u) != 0u
    && pixel == uni.debug_pixel
    && sample_index == uni.debug_sample;
}

fn trace_bounce_base(bounce: u32) -> u32 {
  return TRACE_HEADER_VEC4S + bounce * TRACE_BOUNCE_VEC4S;
}

fn trace_header(lambdas: vec4f, pdf_sum: f32, jx: f32, jy: f32, camera_dir: vec3f) {
  trace[0] = lambdas;
  trace[1] = vec4f(pdf_sum, jx, jy, bitcast<f32>(1u));
  trace[2] = vec4f(camera_dir, 0.0);
}

fn trace_hit(bounce: u32, t: f32, prim: u32, second_triangle: u32, position: vec3f, normal: vec3f) {
  let base = trace_bounce_base(bounce);
  trace[base] = vec4f(t, bitcast<f32>(prim), bitcast<f32>(second_triangle), bitcast<f32>(TRACE_HIT));
  trace[base + 1u] = vec4f(position, 0.0);
  trace[base + 2u] = vec4f(normal, 0.0);
}

fn trace_miss(bounce: u32) {
  let base = trace_bounce_base(bounce);
  trace[base] = vec4f(0.0, bitcast<f32>(0u), bitcast<f32>(0u), bitcast<f32>(TRACE_MISS));
}

fn trace_emissive(bounce: u32, mis_weight: f32, pdf_light_sa: f32, pdf_valid: f32, contribution: vec4f) {
  let base = trace_bounce_base(bounce);
  trace[base + 3u] = vec4f(bitcast<f32>(1u), mis_weight, pdf_light_sa, pdf_valid);
  trace[base + 4u] = contribution;
}

/** occluded_code: TRACE_NEE_UNTESTED (rejected before visibility),
 * TRACE_NEE_VISIBLE, or TRACE_NEE_BLOCKED. Value lanes are meaningful only
 * for TRACE_NEE_VISIBLE; callers pass 0 otherwise. */
fn trace_nee(
  bounce: u32,
  light_point: vec3f,
  pdf_area: f32,
  cos_light: f32,
  occluded_code: u32,
  pdf_sa: f32,
  mis_weight: f32,
  cos_surface: f32,
  contribution: vec4f,
) {
  let base = trace_bounce_base(bounce);
  trace[base + 5u] = vec4f(bitcast<f32>(1u), cos_light, pdf_area, bitcast<f32>(occluded_code));
  trace[base + 6u] = vec4f(light_point, pdf_sa);
  trace[base + 7u] = vec4f(mis_weight, cos_surface, 0.0, 0.0);
  trace[base + 8u] = contribution;
}

fn trace_event_continuous(bounce: u32, wi: vec3f, pdf_sa: f32) {
  let base = trace_bounce_base(bounce);
  trace[base + 9u] = vec4f(bitcast<f32>(TRACE_EVENT_CONTINUOUS), bitcast<f32>(0u), 0.0, 0.0);
  trace[base + 10u] = vec4f(wi, pdf_sa);
}

/** u_lobe / fresnel_f are meaningful for the dielectric lobes; the mirror
 * passes zeros (the decoder nulls them by lobe code). */
fn trace_event_delta(bounce: u32, wi: vec3f, lobe_code: u32, u_lobe: f32, fresnel_f: f32) {
  let base = trace_bounce_base(bounce);
  trace[base + 9u] = vec4f(bitcast<f32>(TRACE_EVENT_DELTA), bitcast<f32>(lobe_code), u_lobe, fresnel_f);
  trace[base + 10u] = vec4f(wi, 0.0);
}

fn trace_event_absorbed(bounce: u32) {
  let base = trace_bounce_base(bounce);
  trace[base + 9u] = vec4f(bitcast<f32>(TRACE_EVENT_ABSORBED), bitcast<f32>(0u), 0.0, 0.0);
}

/** Throughput after the extension event, before roulette compensation —
 * the same instant the CPU observer records. */
fn trace_throughput(bounce: u32, throughput: vec4f) {
  let base = trace_bounce_base(bounce);
  trace[base + 11u] = throughput;
}

fn trace_roulette(bounce: u32, q: f32, u: f32, survived: bool) {
  let base = trace_bounce_base(bounce);
  var code = TRACE_ROULETTE_DIED;
  if (survived) {
    code = TRACE_ROULETTE_SURVIVED;
  }
  trace[base + 12u] = vec4f(bitcast<f32>(code), q, u, 0.0);
}
