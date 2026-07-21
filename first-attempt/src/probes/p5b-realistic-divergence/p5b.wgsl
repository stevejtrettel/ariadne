// P5b: P5's megakernel-vs-wavefront comparison with the two axes P5 omitted
// and a synthetic can model faithfully:
//   - per-bounce stochastic termination (Russian-roulette shaped): a megakernel
//     warp runs as long as its longest-lived thread; the wavefront rebuilds a
//     dense live queue every bounce (double-buffered — the real architecture);
//   - N-way material dispatch (8 classes, heterogeneous costs): a subgroup pays
//     the union of every class present in it; the wavefront runs one coherent
//     indirect dispatch per class.
// Register pressure is deliberately NOT faked (no WGSL control over it; a
// synthetic would measure compiler whims). Prepended: src/sampling/sampling.wgsl.

struct Queue2 {
  counts: array<atomic<u32>, 2>, // double-buffered live queue, selected by bounce parity
}

@group(0) @binding(0) var<storage, read_write> records: array<vec4u>; // 4 vec4u per item
@group(0) @binding(1) var<storage, read_write> live_items: array<u32>; // [parity*N ..]
@group(0) @binding(2) var<storage, read_write> live: Queue2;
@group(0) @binding(3) var<storage, read_write> mat_items: array<u32>; // [class*N ..]
@group(0) @binding(4) var<storage, read_write> mat_counts: array<atomic<u32>, 8>;
@group(0) @binding(5) var<storage, read_write> bounce_state: atomic<u32>;
@group(0) @binding(6) var<uniform> params: vec4u; // x: items, y: survival threshold, z: bounces, w: nway

// Setup-only bind group (writable storage may not share a pass with indirect use).
// Slot layout: classify args at u32 offset 0; class c args at 4*(c+1).
@group(1) @binding(0) var<storage, read_write> indirect_args: array<u32, 36>;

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

// nway=8: classes 0..7. nway=2: classes {0,7} — the same cheap/expensive pair
// as P5, so the two probes' binary rows are comparable.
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
  let base = item * 4u;
  var state = records[base].x ^ records[base + 1u].y ^ records[base + 2u].z ^ records[base + 3u].w;
  for (var r = 0u; r < rounds; r++) {
    state = pcg4d(vec4u(state, r, 0x777u, 0x123u)).x;
  }
  for (var f = 0u; f < 4u; f++) {
    records[base + f] += vec4u(state);
  }
}

@compute @workgroup_size(128)
fn init(@builtin(global_invocation_id) gid: vec3u) {
  let n = params.x;
  if (gid.x < n * 4u) {
    records[gid.x] = pcg4d(vec4u(gid.x, 0xaaaau, 0xbbbbu, 0xccccu));
  }
  if (gid.x < n) {
    live_items[gid.x] = gid.x;
  }
  if (gid.x == 0u) {
    atomicStore(&live.counts[0], n);
    atomicStore(&live.counts[1], 0u);
    atomicStore(&bounce_state, 0u);
    for (var c = 0u; c < 8u; c++) {
      atomicStore(&mat_counts[c], 0u);
    }
  }
}

// ---- Variant A: megakernel with early exit ----

@compute @workgroup_size(128)
fn mega(@builtin(global_invocation_id) gid: vec3u) {
  let item = gid.x;
  if (item >= params.x) {
    return;
  }
  for (var bounce = 0u; bounce < params.z; bounce++) {
    work_item(item, rounds_of(class_of(item, bounce)));
    if (!survives(item, bounce)) {
      break; // the warp keeps running until its longest-lived thread finishes
    }
  }
}

// ---- Variant B: dense double-buffered live queue + per-class dispatch ----

@compute @workgroup_size(1)
fn b_reset() {
  let next = (atomicLoad(&bounce_state) + 1u) & 1u;
  atomicStore(&live.counts[next], 0u);
  for (var c = 0u; c < 8u; c++) {
    atomicStore(&mat_counts[c], 0u);
  }
}

@compute @workgroup_size(1)
fn b_setup_classify() {
  let cur = atomicLoad(&bounce_state) & 1u;
  indirect_args[0] = (atomicLoad(&live.counts[cur]) + 127u) / 128u;
  indirect_args[1] = 1u;
  indirect_args[2] = 1u;
}

@compute @workgroup_size(128)
fn b_classify(@builtin(global_invocation_id) gid: vec3u) {
  let b = atomicLoad(&bounce_state);
  let cur = b & 1u;
  if (gid.x >= atomicLoad(&live.counts[cur])) {
    return;
  }
  let item = live_items[cur * params.x + gid.x];
  let c = class_of(item, b);
  let slot = atomicAdd(&mat_counts[c], 1u);
  mat_items[c * params.x + slot] = item;
}

@compute @workgroup_size(1)
fn b_setup_mats() {
  for (var c = 0u; c < 8u; c++) {
    let base = (c + 1u) * 4u;
    indirect_args[base] = (atomicLoad(&mat_counts[c]) + 127u) / 128u;
    indirect_args[base + 1u] = 1u;
    indirect_args[base + 2u] = 1u;
  }
}

// One coherent kernel per class: every thread in the dispatch runs the same
// round count. Survivors are appended to the next bounce's dense live queue.
fn mat_body(class_index: u32, idx: u32) {
  if (idx >= atomicLoad(&mat_counts[class_index])) {
    return;
  }
  let item = mat_items[class_index * params.x + idx];
  work_item(item, rounds_of(class_index));
  let b = atomicLoad(&bounce_state);
  if (survives(item, b)) {
    let next = (b + 1u) & 1u;
    let slot = atomicAdd(&live.counts[next], 1u);
    live_items[next * params.x + slot] = item;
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
