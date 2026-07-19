// P1: evaluate the sampling generator on the GPU for a batch of test cases so
// the driver can compare bit-for-bit against the TypeScript oracle.
// Prepended at pipeline creation: src/sampling/sampling.wgsl.

struct Case {
  pixel_x: u32,
  pixel_y: u32,
  sample_index: u32,
  axis: u32,
}

struct Output {
  hash_lane: u32,
  value_bits: u32,
}

@group(0) @binding(0) var<storage, read> cases: array<Case>;
@group(0) @binding(1) var<storage, read_write> outputs: array<Output>;
@group(0) @binding(2) var<uniform> seed: u32;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&cases)) {
    return;
  }
  let c = cases[i];
  let mix = sample_seed_mix(seed);
  let lane = pcg4d(vec4u(c.pixel_x, c.pixel_y, c.sample_index, c.axis ^ mix)).x;
  outputs[i] = Output(lane, bitcast<u32>(unit_from_u32(lane)));
}
