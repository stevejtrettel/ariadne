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
  let hit = intersect_scene(rec_position(rec), rec_direction(rec), ORIGIN_EPSILON);
  if (hit.t < 0.0) {
    return; // open sky: misses die here, in place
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
  let t = rec_hit_t(rec);
  let prim = rec_hit_prim(rec);
  let second = rec_hit_second_triangle(rec);
  let position = rec_position(rec) + rec_direction(rec) * t;
  let normal = prim_normal(prim, position, second);
  shade_and_extend(rec, SceneHit(t, position, normal, prim, second));
}
