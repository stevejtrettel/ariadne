// P7 candidate (c): fixed-point u32 with subgroup pre-aggregation — a
// separate module because `enable subgroups` fails to compile on devices
// without the feature (created only when DeviceContext.hasSubgroups).
//
// One cluster per subgroup per channel: lanes whose pixel matches lane 0's
// pixel pool their quanta through subgroupAdd and lane 0 pays one atomic for
// all of them; non-matching lanes fall back to individual atomics. Under a
// hotspot most of a subgroup targets the hot pixel, so up to ~subgroup-size
// atomics collapse into one exactly where contention peaks. Subgroup
// built-ins stay in uniform control flow (the P5c Tint lesson): no early
// returns — dead lanes are masked, with pixel sentinel 0xffffffff.

enable subgroups;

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
const DEAD = 0xffffffffu;

@compute @workgroup_size(WG)
fn fixed_subgroup(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(subgroup_invocation_id) sid: u32,
) {
  let i = gid.x;
  let live = i < params.n;
  let safe = min(i, params.n - 1u);
  let pixel = select(DEAD, splats[safe].x, live);
  // Dead lanes sit at the tail of the dispatch, so lane 0 of any subgroup
  // with work is live and leader_pixel is a real pixel.
  let leader_pixel = subgroupBroadcastFirst(pixel);
  let matches = live && pixel == leader_pixel;
  for (var c = 0u; c < 3u; c++) {
    let v = select(0.0, bitcast<f32>(splats[safe][1u + c]), live);
    let q = u32(round(v * params.scale));
    let cluster = subgroupAdd(select(0u, q, matches));
    if (sid == 0u && leader_pixel != DEAD) {
      atomicAdd(&film_u32[leader_pixel * 3u + c], cluster);
    }
    if (live && !matches) {
      atomicAdd(&film_u32[pixel * 3u + c], q);
    }
  }
}
