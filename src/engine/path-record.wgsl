// Semantic accessors over the design/05 path record (the emitted layout
// snippet from record-layout.ts provides the PathRecord struct and
// queue_load/queue_append; this hand-written layer names the lanes).
//
//   g0 = position.xyz | prevBsdfPdf
//   g1 = direction.xyz | bounceFlags (u32 bitcast: bounce in bits 0–15,
//        flags in bits 16–31; FLAG_PREV_DELTA = bit 16)
//   g2 = throughput lanes (sensor-frame, design/04)
//   g3 = pixel (u32 bitcast) | sampleIndex (u32 bitcast) | reserved0 | reserved1
//        Hit-queue occupancy (design/05): reserved0 = t, reserved1 = packed
//        primId (bits 0–15) | secondTriangle (bit 16).

const FLAG_PREV_DELTA: u32 = 0x10000u;

fn rec_position(r: PathRecord) -> vec3f {
  return r.g0.xyz;
}
fn rec_prev_pdf(r: PathRecord) -> f32 {
  return r.g0.w;
}
fn rec_direction(r: PathRecord) -> vec3f {
  return r.g1.xyz;
}
fn rec_bounce(r: PathRecord) -> u32 {
  return bitcast<u32>(r.g1.w) & 0xffffu;
}
fn rec_prev_was_delta(r: PathRecord) -> bool {
  return (bitcast<u32>(r.g1.w) & FLAG_PREV_DELTA) != 0u;
}
fn rec_throughput(r: PathRecord) -> vec4f {
  return r.g2;
}
fn rec_pixel(r: PathRecord) -> u32 {
  return bitcast<u32>(r.g3.x);
}
fn rec_sample_index(r: PathRecord) -> u32 {
  return bitcast<u32>(r.g3.y);
}
fn rec_hit_t(r: PathRecord) -> f32 {
  return r.g3.z;
}
fn rec_hit_prim(r: PathRecord) -> u32 {
  return bitcast<u32>(r.g3.w) & 0xffffu;
}
fn rec_hit_second_triangle(r: PathRecord) -> u32 {
  return (bitcast<u32>(r.g3.w) >> 16u) & 1u;
}

fn make_record(
  position: vec3f,
  prev_pdf: f32,
  direction: vec3f,
  bounce: u32,
  prev_was_delta: bool,
  throughput: vec4f,
  pixel: u32,
  sample_index: u32,
) -> PathRecord {
  var flags = bounce & 0xffffu;
  if (prev_was_delta) {
    flags |= FLAG_PREV_DELTA;
  }
  var r: PathRecord;
  r.g0 = vec4f(position, prev_pdf);
  r.g1 = vec4f(direction, bitcast<f32>(flags));
  r.g2 = throughput;
  r.g3 = vec4f(bitcast<f32>(pixel), bitcast<f32>(sample_index), 0.0, 0.0);
  return r;
}

fn record_with_hit(r_in: PathRecord, t: f32, prim: u32, second_triangle: u32) -> PathRecord {
  var r = r_in;
  r.g3.z = t;
  r.g3.w = bitcast<f32>((prim & 0xffffu) | (second_triangle << 16u));
  return r;
}
