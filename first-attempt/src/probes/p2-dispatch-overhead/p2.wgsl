// P2 kernels. `touch` is the minimal non-eliminable dispatch: one thread
// writes one word. `pingpong` forces a read-after-write hazard between
// consecutive dispatches. `idle` models an over-provisioned launch: threads
// beyond the live count exit immediately (pbrt's max-launch strategy).

@group(0) @binding(0) var<storage, read_write> a: array<u32>;
@group(0) @binding(1) var<storage, read_write> b: array<u32>;
@group(0) @binding(2) var<uniform> live_count: u32;

@compute @workgroup_size(64)
fn touch(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x == 0u) {
    a[0] = a[0] + 1u;
  }
}

@compute @workgroup_size(64)
fn pingpong(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x == 0u) {
    b[0] = a[0] + 1u;
  }
}

@compute @workgroup_size(64)
fn pingpong_back(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x == 0u) {
    a[0] = b[0] + 1u;
  }
}

@compute @workgroup_size(256)
fn idle(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= live_count) {
    return;
  }
  // Minimal live work: one hash round and a write.
  var v = gid.x * 747796405u + 2891336453u;
  v ^= v >> 16u;
  a[1u + (gid.x % 1024u)] = v;
}
