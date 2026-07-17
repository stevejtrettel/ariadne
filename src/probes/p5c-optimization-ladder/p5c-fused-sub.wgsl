// P5c rung 4: the fused kernel with subgroup-aggregated queue appends.
// Compiled only when the optional 'subgroups' feature is present (detect and
// exploit, never require). Two structural changes versus p5c-fused.wgsl:
//   - mat kernels use no early return: subgroup builtins demand uniform
//     control flow, so invalid lanes carry a `valid` flag instead of exiting;
//   - the survivor append aggregates per destination class: one atomicAdd per
//     subgroup per class instead of one per surviving thread, with lane order
//     preserved (which also keeps queues closer to item order downstream).
// Prepended: src/sampling/sampling.wgsl.

enable subgroups;

override SPLIT: u32 = 1u;

@group(0) @binding(0) var<storage, read_write> records0: array<vec4u>;
@group(0) @binding(1) var<storage, read_write> records1: array<vec4u>;
@group(0) @binding(2) var<storage, read_write> mat_items: array<u32>;
@group(0) @binding(3) var<storage, read_write> mat_counts: array<atomic<u32>, 16>;
@group(0) @binding(4) var<storage, read_write> bounce_state: atomic<u32>;
@group(0) @binding(5) var<uniform> params: vec4u;

@group(1) @binding(0) var<storage, read_write> indirect_args: array<u32, 32>;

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
  let valid = idx < atomicLoad(&mat_counts[cur + class_index]);
  var item = 0u;
  if (valid) {
    item = mat_items[(cur + class_index) * params.x + idx];
    work_item(item, rounds_of(class_index));
  }
  // Aggregated append, one class at a time. Every subgroup builtin is called
  // unconditionally at loop top level: Tint's uniformity analysis rejects
  // subgroup ops inside branches it cannot prove subgroup-uniform (including
  // branches on subgroupAny), so the guards live on the scalar operations.
  let want = valid && survives(item, b);
  let next_class = class_of(item, b + 1u);
  let nparity = ((b + 1u) & 1u) * 8u;
  for (var c = 0u; c < 8u; c++) {
    let w = want && (next_class == c);
    let inc = select(0u, 1u, w);
    let total = subgroupAdd(inc);
    let prefix = subgroupExclusiveAdd(inc);
    var base = 0u;
    if (subgroupElect() && total > 0u) {
      base = atomicAdd(&mat_counts[nparity + c], total);
    }
    base = subgroupBroadcastFirst(base);
    if (w) {
      mat_items[(nparity + c) * params.x + base + prefix] = item;
    }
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
