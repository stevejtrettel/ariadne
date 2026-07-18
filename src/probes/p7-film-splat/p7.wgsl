// P7 — film-splat idiom under contention (design/09, decision 3): one splat
// stream accumulated into a 3-channel film by each candidate idiom, so the
// idioms differ in nothing but the accumulate. Bindings are shared across
// every entry point (probes/harness/layout.ts):
//
//   0: splats   — n × vec4<u32>: (pixel index, bitcast f32 x, y, z)
//   1: film_u32 — numPixels·3 atomic accumulator (CAS f32 bits, or fixed
//                 quanta — one buffer, two readings)
//   2: film_f32 — numPixels·3 plain floats (unsafe baseline's film; the
//                 fixed candidates' resolve target)
//   3: params

struct Params {
  n: u32,
  scale: f32,
  pad0: u32,
  pad1: u32,
}

@group(0) @binding(0) var<storage, read_write> splats: array<vec4<u32>>;
@group(0) @binding(1) var<storage, read_write> film_u32: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> film_f32: array<f32>;
@group(0) @binding(3) var<uniform> params: Params;

const WG = 256u;

@compute @workgroup_size(WG)
fn reset_u32(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x < arrayLength(&film_u32)) {
    atomicStore(&film_u32[gid.x], 0u);
  }
}

@compute @workgroup_size(WG)
fn reset_f32(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x < arrayLength(&film_f32)) {
    film_f32[gid.x] = 0.0;
  }
}

// Baseline: plain read-add-store — what PT is allowed because one path owns
// its pixel. Under shared pixels it loses updates by design; it prices the
// memory pattern minus atomicity, and its measured loss says how real the
// race is on this hardware.
@compute @workgroup_size(WG)
fn unsafe_add(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= params.n) {
    return;
  }
  let base = splats[i].x * 3u;
  for (var c = 0u; c < 3u; c++) {
    film_f32[base + c] = film_f32[base + c] + bitcast<f32>(splats[i][1u + c]);
  }
}

// Candidate (a): CAS-loop float add — exact f32 adds, but a retry loop under
// contention (atomicCompareExchangeWeak may also fail spuriously; the loop
// covers both). Accumulation order is scheduling-dependent: expect
// nondeterminism where pixels are shared.
@compute @workgroup_size(WG)
fn cas_f32(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= params.n) {
    return;
  }
  let base = splats[i].x * 3u;
  for (var c = 0u; c < 3u; c++) {
    let v = bitcast<f32>(splats[i][1u + c]);
    var old = atomicLoad(&film_u32[base + c]);
    loop {
      let proposed = bitcast<u32>(bitcast<f32>(old) + v);
      let result = atomicCompareExchangeWeak(&film_u32[base + c], old, proposed);
      if (result.exchanged) {
        break;
      }
      old = result.old_value;
    }
  }
}

// Candidate (b): fixed-point u32 — quantize to integer quanta, hardware
// atomicAdd, no retry. Integer addition is order-independent, so the
// accumulated film is bit-reproducible across runs. Adds are unconditional
// (a zero quantum still pays its atomic) so the idiom is measured, not the
// workload's sparsity.
@compute @workgroup_size(WG)
fn fixed_u32(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= params.n) {
    return;
  }
  let base = splats[i].x * 3u;
  for (var c = 0u; c < 3u; c++) {
    let q = u32(round(bitcast<f32>(splats[i][1u + c]) * params.scale));
    atomicAdd(&film_u32[base + c], q);
  }
}

// The per-wave resolve: drain quanta into the float master and zero the
// accumulator — this is what bounds fixed-point overflow to one wave's
// worth. Dispatched over channels, not splats; priced as part of every
// fixed-candidate wave.
@compute @workgroup_size(WG)
fn resolve_fixed(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= arrayLength(&film_f32)) {
    return;
  }
  let q = atomicExchange(&film_u32[i], 0u);
  film_f32[i] = film_f32[i] + f32(q) / params.scale;
}
