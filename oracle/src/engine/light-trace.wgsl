// Light-microscope trace writes (design/07 amendment). Assembled into the
// light shader after scene-common (needs `uni`), the camera trace.wgsl (which
// declares the shared `trace` binding at @group(0) @binding(3) and the
// `trace_active` guard — reused here), and the emitted LIGHT_TRACE_* layout
// constants.
//
// Discipline (light-trace-layout.ts is the layout authority): every helper is
// called only under trace_active(slot, wave); each vec4 is written whole by
// exactly one helper on one code path — no read-modify-write, so poison
// survives wherever nothing fired.

fn light_trace_vertex_base(v: u32) -> u32 {
  return LIGHT_TRACE_HEADER_VEC4S + v * LIGHT_TRACE_VERTEX_VEC4S;
}

fn light_trace_header(
  lambdas: vec4f,
  pdf_sum: f32,
  pdf_area: f32,
  cos0: f32,
  e_point: vec3f,
  e_normal: vec3f,
  e_dir: vec3f,
) {
  trace[0] = lambdas;
  trace[1] = vec4f(pdf_sum, pdf_area, cos0, bitcast<f32>(1u));
  trace[2] = vec4f(e_point, 0.0);
  trace[3] = vec4f(e_normal, 0.0);
  trace[4] = vec4f(e_dir, 0.0);
}

/** Write one camera-connection record (3 vec4s at `conn_base`): connA
 * (status + film coords + distance), connB (pixel + importance terms), and
 * the pre-λ-division contribution. `conn_base` is 5 for splat₀, else
 * vertexBase + 3. */
fn light_trace_connection(
  conn_base: u32,
  status: u32,
  film_x: f32,
  film_y: f32,
  distance: f32,
  pixel: u32,
  cos_theta: f32,
  importance: f32,
  cos_vertex: f32,
  contribution: vec4f,
) {
  trace[conn_base] = vec4f(bitcast<f32>(status), film_x, film_y, distance);
  trace[conn_base + 1u] = vec4f(bitcast<f32>(pixel), cos_theta, importance, cos_vertex);
  trace[conn_base + 2u] = contribution;
}

fn light_trace_hit(v: u32, t: f32, prim: u32, second_triangle: u32, position: vec3f, normal: vec3f) {
  let base = light_trace_vertex_base(v);
  trace[base] = vec4f(
    t,
    bitcast<f32>(prim),
    bitcast<f32>(second_triangle),
    bitcast<f32>(LIGHT_TRACE_HIT),
  );
  trace[base + 1u] = vec4f(position, 0.0);
  trace[base + 2u] = vec4f(normal, 0.0);
}

fn light_trace_miss(v: u32) {
  let base = light_trace_vertex_base(v);
  trace[base] = vec4f(0.0, 0.0, 0.0, bitcast<f32>(LIGHT_TRACE_MISS));
}

fn light_trace_event_continuous(v: u32, wi: vec3f, pdf_sa: f32) {
  let base = light_trace_vertex_base(v);
  trace[base + 6u] = vec4f(bitcast<f32>(LIGHT_EVENT_CONTINUOUS), bitcast<f32>(0u), 0.0, 0.0);
  trace[base + 7u] = vec4f(wi, pdf_sa);
}

fn light_trace_event_delta(v: u32, wi: vec3f, lobe_code: u32, u_lobe: f32, fresnel_f: f32) {
  let base = light_trace_vertex_base(v);
  trace[base + 6u] = vec4f(bitcast<f32>(LIGHT_EVENT_DELTA), bitcast<f32>(lobe_code), u_lobe, fresnel_f);
  trace[base + 7u] = vec4f(wi, 0.0);
}

fn light_trace_event_absorbed(v: u32) {
  let base = light_trace_vertex_base(v);
  trace[base + 6u] = vec4f(bitcast<f32>(LIGHT_EVENT_ABSORBED), bitcast<f32>(0u), 0.0, 0.0);
}

fn light_trace_throughput(v: u32, throughput: vec4f) {
  let base = light_trace_vertex_base(v);
  trace[base + 8u] = throughput;
}

fn light_trace_roulette(v: u32, q: f32, u: f32, survived: bool) {
  let base = light_trace_vertex_base(v);
  var code = LIGHT_ROULETTE_DIED;
  if (survived) {
    code = LIGHT_ROULETTE_SURVIVED;
  }
  trace[base + 9u] = vec4f(bitcast<f32>(code), q, u, 0.0);
}
