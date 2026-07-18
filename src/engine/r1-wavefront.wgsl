// R1 — one fused stage per bounce (design/03): intersect + shade + NEE +
// roulette in a single kernel over the live-ray queue; survivors append to
// the next bounce's queue (double-buffered, compaction by construction).

@compute @workgroup_size(64)
fn bounce_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= queue_in_count) {
    return;
  }
  let rec = queue_load(i);
  let hit = intersect_scene(rec_position(rec), rec_direction(rec), 0.0);
  if (hit.t < 0.0) {
    // open sky — the microscope must see the miss (a hit/miss fork site).
    if (trace_active(rec_pixel(rec), rec_sample_index(rec))) {
      trace_miss(rec_bounce(rec));
    }
    return;
  }
  shade_and_extend(rec, hit);
}
