// P5: the same synthetic transport loop two ways. Each "bounce", every item
// takes a cheap or an expensive path (hash-chosen; fraction swept by the
// driver). Variant A runs the whole loop in one kernel — divergent threads
// share subgroups. Variant B classifies items into two queues per bounce and
// runs one coherent kernel per class, using the P3 idiom, with the bounce
// counter itself GPU-resident so the CPU encodes a fixed command stream.
// Prepended at pipeline creation: src/sampling/sampling.wgsl.

const CHEAP_ROUNDS = 4u;
const EXPENSIVE_ROUNDS = 64u;

struct Queue {
  count: atomic<u32>,
  items: array<u32>,
}

@group(0) @binding(0) var<storage, read_write> records: array<vec4u>; // 4 vec4u per item
@group(0) @binding(1) var<storage, read_write> cheap_queue: Queue;
@group(0) @binding(2) var<storage, read_write> expensive_queue: Queue;
@group(0) @binding(3) var<storage, read_write> bounce_state: atomic<u32>;
@group(0) @binding(4) var<uniform> params: vec4u; // x: item count, y: threshold, z: bounces

// Own bind group, bound only by wf_setup_indirect: a writable-storage binding
// may not coexist in a pass with indirect-dispatch use of the same buffer.
@group(1) @binding(0) var<storage, read_write> indirect_args: array<u32, 8>; // [0..3): cheap, [4..7): expensive

fn is_expensive(item: u32, bounce: u32) -> bool {
  return pcg4d(vec4u(item, bounce, 0xd1ceu, 0x5eedu)).x < params.y;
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
fn init_records(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x < params.x * 4u) {
    records[gid.x] = pcg4d(vec4u(gid.x, 0xaaaau, 0xbbbbu, 0xccccu));
  }
}

// ---- Variant A: megakernel ----

@compute @workgroup_size(128)
fn mega(@builtin(global_invocation_id) gid: vec3u) {
  let item = gid.x;
  if (item >= params.x) {
    return;
  }
  for (var bounce = 0u; bounce < params.z; bounce++) {
    if (is_expensive(item, bounce)) {
      work_item(item, EXPENSIVE_ROUNDS);
    } else {
      work_item(item, CHEAP_ROUNDS);
    }
  }
}

// ---- Variant B: classified two-queue wavefront ----

@compute @workgroup_size(1)
fn wf_frame_init() {
  atomicStore(&bounce_state, 0u);
}

@compute @workgroup_size(1)
fn wf_reset_queues() {
  atomicStore(&cheap_queue.count, 0u);
  atomicStore(&expensive_queue.count, 0u);
}

@compute @workgroup_size(128)
fn wf_classify(@builtin(global_invocation_id) gid: vec3u) {
  let item = gid.x;
  if (item >= params.x) {
    return;
  }
  let bounce = atomicLoad(&bounce_state);
  if (is_expensive(item, bounce)) {
    expensive_queue.items[atomicAdd(&expensive_queue.count, 1u)] = item;
  } else {
    cheap_queue.items[atomicAdd(&cheap_queue.count, 1u)] = item;
  }
}

@compute @workgroup_size(1)
fn wf_setup_indirect() {
  indirect_args[0] = (atomicLoad(&cheap_queue.count) + 127u) / 128u;
  indirect_args[1] = 1u;
  indirect_args[2] = 1u;
  indirect_args[4] = (atomicLoad(&expensive_queue.count) + 127u) / 128u;
  indirect_args[5] = 1u;
  indirect_args[6] = 1u;
}

@compute @workgroup_size(128)
fn wf_cheap(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x < atomicLoad(&cheap_queue.count)) {
    work_item(cheap_queue.items[gid.x], CHEAP_ROUNDS);
  }
}

@compute @workgroup_size(128)
fn wf_expensive(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x < atomicLoad(&expensive_queue.count)) {
    work_item(expensive_queue.items[gid.x], EXPENSIVE_ROUNDS);
  }
}

@compute @workgroup_size(1)
fn wf_advance_bounce() {
  atomicAdd(&bounce_state, 1u);
}
