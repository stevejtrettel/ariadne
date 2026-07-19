// P4: stream records through a read-modify-write kernel — the wavefront stage
// access pattern — at varying record sizes and layouts. STRIDE is the record
// size in vec4u units (16 B each), set per pipeline via an override constant.

override STRIDE: u32 = 4u;

@group(0) @binding(0) var<storage, read_write> aos: array<vec4u>;
@group(0) @binding(1) var<storage, read_write> soa0: array<vec4u>;
@group(0) @binding(2) var<storage, read_write> soa1: array<vec4u>;
@group(0) @binding(3) var<storage, read_write> soa2: array<vec4u>;
@group(0) @binding(4) var<storage, read_write> soa3: array<vec4u>;
@group(0) @binding(5) var<uniform> record_count: u32;

fn fold(v: vec4u) -> u32 {
  return v.x ^ v.y ^ v.z ^ v.w;
}

// One record contiguous: STRIDE consecutive vec4s per item.
@compute @workgroup_size(128)
fn rmw_aos(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= record_count) {
    return;
  }
  let base = i * STRIDE;
  var acc = 0u;
  for (var f = 0u; f < STRIDE; f++) {
    acc ^= fold(aos[base + f]);
  }
  for (var f = 0u; f < STRIDE; f++) {
    aos[base + f] += vec4u(acc);
  }
}

// 64-byte record split one field-group per buffer (full SoA at this size).
@compute @workgroup_size(128)
fn rmw_soa4(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= record_count) {
    return;
  }
  let acc = fold(soa0[i]) ^ fold(soa1[i]) ^ fold(soa2[i]) ^ fold(soa3[i]);
  soa0[i] += vec4u(acc);
  soa1[i] += vec4u(acc);
  soa2[i] += vec4u(acc);
  soa3[i] += vec4u(acc);
}

// 64-byte record as two 32-byte chunks (the hybrid the platform doc predicts
// the storage-buffer budget will force).
@compute @workgroup_size(128)
fn rmw_hybrid2(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= record_count) {
    return;
  }
  let b0 = i * 2u;
  let acc = fold(soa0[b0]) ^ fold(soa0[b0 + 1u]) ^ fold(soa1[b0]) ^ fold(soa1[b0 + 1u]);
  soa0[b0] += vec4u(acc);
  soa0[b0 + 1u] += vec4u(acc);
  soa1[b0] += vec4u(acc);
  soa1[b0 + 1u] += vec4u(acc);
}
