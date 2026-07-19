// P5c rungs 2-3: classification-at-production. There is no classify pass and
// no live queue — the material kernels themselves classify each survivor for
// the NEXT bounce and append it directly into the next bounce's per-class
// queue (double-buffered by bounce parity). Per bounce: reset, setup, one
// pass containing all 8 material dispatches, advance — 4 passes instead of 13.
//
// SPLIT selects the record layout (P4's result applied to the transport loop):
//   0 — AoS: one buffer, 4 vec4u per item;
//   1 — hybrid×2: two buffers, 2 vec4u per item each.
// Prepended: src/sampling/sampling.wgsl.

override SPLIT: u32 = 0u;

@group(0) @binding(0) var<storage, read_write> records0: array<vec4u>;
@group(0) @binding(1) var<storage, read_write> records1: array<vec4u>;
@group(0) @binding(2) var<storage, read_write> mat_items: array<u32>; // [(parity*8+c)*N ..]
@group(0) @binding(3) var<storage, read_write> mat_counts: array<atomic<u32>, 16>;
@group(0) @binding(4) var<storage, read_write> bounce_state: atomic<u32>;
@group(0) @binding(5) var<uniform> params: vec4u; // x: items, y: survival threshold, z: bounces, w: nway

@group(1) @binding(0) var<storage, read_write> indirect_args: array<u32, 32>; // class c at 4*c

fn rounds_of(class_index: u32) -> u32 {
  switch class_index {
    case 0u: { return 4u; }
    case 1u: { return 8u; }
    case 2u: { return 12u; }
    case 3u: { return 16u; }
    case 4u: { return 24u; }
    case 5u: { return 32u; }
    case 6u: { return 48u; }
    default: { return 64u; }
  }
}

fn class_of(item: u32, bounce: u32) -> u32 {
  let c = pcg4d(vec4u(item, bounce, 0xc1a55u, 0x8e7u)).x % params.w;
  if (params.w == 2u) {
    return c * 7u;
  }
  return c;
}

fn survives(item: u32, bounce: u32) -> bool {
  return pcg4d(vec4u(item, bounce, 0x5a1eu, 0xdec4u)).x < params.y;
}

// Identical arithmetic to P5b's work_item; only the storage layout varies.
fn work_item(item: u32, rounds: u32) {
  var state: u32;
  if (SPLIT == 0u) {
    let base = item * 4u;
    state = records0[base].x ^ records0[base + 1u].y ^ records0[base + 2u].z ^ records0[base + 3u].w;
  } else {
    let base = item * 2u;
    state = records0[base].x ^ records0[base + 1u].y ^ records1[base].z ^ records1[base + 1u].w;
  }
  for (var r = 0u; r < rounds; r++) {
    state = pcg4d(vec4u(state, r, 0x777u, 0x123u)).x;
  }
  if (SPLIT == 0u) {
    let base = item * 4u;
    for (var f = 0u; f < 4u; f++) {
      records0[base + f] += vec4u(state);
    }
  } else {
    let base = item * 2u;
    records0[base] += vec4u(state);
    records0[base + 1u] += vec4u(state);
    records1[base] += vec4u(state);
    records1[base + 1u] += vec4u(state);
  }
}

@compute @workgroup_size(1)
fn f_reset() {
  for (var i = 0u; i < 16u; i++) {
    atomicStore(&mat_counts[i], 0u);
  }
  atomicStore(&bounce_state, 0u);
}

// Records init + bounce-0 classification straight into parity-0 class queues.
@compute @workgroup_size(128)
fn init(@builtin(global_invocation_id) gid: vec3u) {
  let n = params.x;
  if (gid.x < n * 4u) {
    let value = pcg4d(vec4u(gid.x, 0xaaaau, 0xbbbbu, 0xccccu));
    if (SPLIT == 0u) {
      records0[gid.x] = value;
    } else {
      let item = gid.x / 4u;
      let lane = gid.x % 4u;
      if (lane < 2u) {
        records0[item * 2u + lane] = value;
      } else {
        records1[item * 2u + lane - 2u] = value;
      }
    }
  }
  if (gid.x < n) {
    let c = class_of(gid.x, 0u);
    let slot = atomicAdd(&mat_counts[c], 1u);
    mat_items[c * n + slot] = gid.x;
  }
}

@compute @workgroup_size(1)
fn b_reset() {
  let next = ((atomicLoad(&bounce_state) + 1u) & 1u) * 8u;
  for (var c = 0u; c < 8u; c++) {
    atomicStore(&mat_counts[next + c], 0u);
  }
}

@compute @workgroup_size(1)
fn b_setup() {
  let cur = (atomicLoad(&bounce_state) & 1u) * 8u;
  for (var c = 0u; c < 8u; c++) {
    indirect_args[c * 4u] = (atomicLoad(&mat_counts[cur + c]) + 127u) / 128u;
    indirect_args[c * 4u + 1u] = 1u;
    indirect_args[c * 4u + 2u] = 1u;
  }
}

fn mat_body(class_index: u32, idx: u32) {
  let b = atomicLoad(&bounce_state);
  let cur = (b & 1u) * 8u;
  if (idx >= atomicLoad(&mat_counts[cur + class_index])) {
    return;
  }
  let item = mat_items[(cur + class_index) * params.x + idx];
  work_item(item, rounds_of(class_index));
  if (survives(item, b)) {
    // Classification-at-production: the class for the NEXT bounce is computed
    // here and the item goes straight into that queue.
    let nc = ((b + 1u) & 1u) * 8u + class_of(item, b + 1u);
    let slot = atomicAdd(&mat_counts[nc], 1u);
    mat_items[nc * params.x + slot] = item;
  }
}

@compute @workgroup_size(128)
fn mat0(@builtin(global_invocation_id) gid: vec3u) { mat_body(0u, gid.x); }
@compute @workgroup_size(128)
fn mat1(@builtin(global_invocation_id) gid: vec3u) { mat_body(1u, gid.x); }
@compute @workgroup_size(128)
fn mat2(@builtin(global_invocation_id) gid: vec3u) { mat_body(2u, gid.x); }
@compute @workgroup_size(128)
fn mat3(@builtin(global_invocation_id) gid: vec3u) { mat_body(3u, gid.x); }
@compute @workgroup_size(128)
fn mat4(@builtin(global_invocation_id) gid: vec3u) { mat_body(4u, gid.x); }
@compute @workgroup_size(128)
fn mat5(@builtin(global_invocation_id) gid: vec3u) { mat_body(5u, gid.x); }
@compute @workgroup_size(128)
fn mat6(@builtin(global_invocation_id) gid: vec3u) { mat_body(6u, gid.x); }
@compute @workgroup_size(128)
fn mat7(@builtin(global_invocation_id) gid: vec3u) { mat_body(7u, gid.x); }

@compute @workgroup_size(1)
fn b_advance() {
  atomicAdd(&bounce_state, 1u);
}
