// R2 — two stages per bounce (design/03): intersect appends hits to the hit
// queue (the ray record with its reserved lanes occupied by t and packed
// primitive identity — design/05's hit record, no growth); shade reconstructs
// the hit point and normal from (t, prim, triangle bit) — the recoverability
// rule exercised for real — then shades and extends.

@compute @workgroup_size(64)
fn intersect_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= queue_in_count) {
    return;
  }
  let rec = queue_load(i);
  let hit = intersect_scene(rec_position(rec), rec_direction(rec), 0.0);
  if (hit.t < 0.0) {
    // open sky: misses die here, in place — traced (a hit/miss fork site).
    if (trace_active(rec_pixel(rec), rec_sample_index(rec))) {
      trace_miss(rec_bounce(rec));
    }
    return;
  }
  queue_append(record_with_hit(rec, hit.t, hit.prim, hit.second_triangle));
}

@compute @workgroup_size(64)
fn shade_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= queue_in_count) {
    return;
  }
  let rec = queue_load(i);
  let prim = rec_hit_prim(rec);
  let second = rec_hit_second_triangle(rec);
  // Reconstruction is re-intersection of the known primitive (design/08):
  // same origin, direction, and arithmetic as the intersect stage, so the
  // result is bitwise its hit — including the barycentric-accurate position
  // the origin offset's near-zero branch requires. The former
  // origin + t·direction reconstruction carried ~t·ε absolute error and
  // broke NEE self-occlusion on the coordinate-plane quads the moment
  // t_min stopped masking it (experiment 008's second mid-run finding).
  let hit = intersect_prim(prim, rec_position(rec), rec_direction(rec), 0.0);
  shade_and_extend(rec, SceneHit(hit.t, hit.position, hit.normal, prim, second));
}
