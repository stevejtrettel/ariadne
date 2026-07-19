// P3: the wavefront queue idiom, end to end. This file is deliberately a
// tutorial — it is the pattern every queue in milestone 1 will follow.
//
// Stage A (`produce`) appends a hash-selected subset of items to a queue with
// an atomic counter. A one-thread setup kernel (`setup_indirect`) converts the
// count into workgroup counts. Stage B consumes the queue three ways:
//   consume via dispatchWorkgroupsIndirect  (the device-side chain),
//   consume via an exact CPU-known dispatch (baseline; impossible in real frames),
//   consume via a maximum-size launch whose excess threads exit (pbrt's strategy).
// The consume kernels are identical; only the dispatch differs.
//
// Prepended at pipeline creation: src/sampling/sampling.wgsl (pcg4d etc.).

struct Queue {
  count: atomic<u32>,
  items: array<u32>,
}

@group(0) @binding(0) var<storage, read_write> queue: Queue;
@group(0) @binding(1) var<storage, read_write> checksum: atomic<u32>;
@group(0) @binding(2) var<uniform> params: vec4u; // x: item count, y: selection threshold (u32-scaled), z,w: unused

// The indirect-args buffer lives in its own bind group, bound ONLY by the
// setup kernel: a buffer bound as writable storage in a pass may not also be
// the pass's indirect-dispatch source, so the consuming pass must not bind it.
@group(1) @binding(0) var<storage, read_write> indirect_args: array<u32, 3>;

const SEL_KEY = vec3u(0x51e23u, 0x9b4au, 0x1c0deu);

fn selected(item: u32) -> bool {
  // Compare hashes as u32s rather than floats: exact, and mirrored exactly by
  // the TS oracle.
  return pcg4d(vec4u(item, SEL_KEY.x, SEL_KEY.y, SEL_KEY.z)).x < params.y;
}

@compute @workgroup_size(64)
fn reset() {
  atomicStore(&queue.count, 0u);
  atomicStore(&checksum, 0u);
}

// Stage A: the append pattern. One atomicAdd claims a slot; the write fills it.
@compute @workgroup_size(64)
fn produce(@builtin(global_invocation_id) gid: vec3u) {
  let item = gid.x;
  if (item >= params.x) {
    return;
  }
  if (selected(item)) {
    let slot = atomicAdd(&queue.count, 1u);
    queue.items[slot] = item;
  }
}

// Count -> workgroup counts. One thread; the whole point is that the CPU never
// sees the number.
@compute @workgroup_size(1)
fn setup_indirect() {
  let count = atomicLoad(&queue.count);
  indirect_args[0] = (count + 63u) / 64u;
  indirect_args[1] = 1u;
  indirect_args[2] = 1u;
}

// Stage B: consume. The guard against `count` is required in every dispatch
// strategy (even exact dispatches round up to workgroup granularity); under
// max-launch it is also what makes over-provisioning safe.
@compute @workgroup_size(64)
fn consume(@builtin(global_invocation_id) gid: vec3u) {
  let slot = gid.x;
  if (slot >= atomicLoad(&queue.count)) {
    return;
  }
  let item = queue.items[slot];
  // Wrapping-add of a hash is an order-independent checksum: it verifies the
  // consumed multiset regardless of nondeterministic append order.
  atomicAdd(&checksum, pcg4d(vec4u(item, 0xc0ffeeu, 0xbeefu, 0xf00du)).x);
}
