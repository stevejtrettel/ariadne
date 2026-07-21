// Raygen: one thread per pixel builds the wave's camera-ray record and
// appends it to the output queue (records-in-queues from the first stage).
// Shared by R1 and R2. Also counts the wave's sample into the film.

@compute @workgroup_size(8, 8)
fn raygen_main(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= uni.width || gid.y >= uni.height) {
    return;
  }
  let px = gid.x;
  let py = gid.y;
  let pixel = py * uni.width + px;
  let sample_index = uni.sample_base;

  let jx = sample_value(px, py, sample_index, base_axis(SLOT_FILM_X), uni.seed_mix);
  let jy = sample_value(px, py, sample_index, base_axis(SLOT_FILM_Y), uni.seed_mix);
  let direction = pinhole_ray_direction(
    uni.camera_forward,
    uni.camera_right,
    uni.camera_up,
    uni.focal_length,
    uni.film_width,
    uni.film_height,
    f32(px),
    f32(py),
    f32(uni.width),
    f32(uni.height),
    jx,
    jy,
  );

  // Path-microscope header (design/07): wavelengths recomputed here exactly
  // as the shade stage recomputes them (guarded — free when disabled).
  if (trace_active(pixel, sample_index)) {
    let wavelength_u = sample_value(px, py, sample_index, base_axis(SLOT_WAVELENGTH), uni.seed_mix);
    trace_header(
      path_wavelengths(wavelength_u),
      wavelength_pdf_sum(wavelength_u),
      jx,
      jy,
      direction,
    );
  }

  // The pinhole camera is a delta endpoint: PREV_DELTA set, no density.
  queue_append(make_record(
    uni.camera_position,
    0.0,
    direction,
    0u,
    true,
    vec4f(1.0),
    pixel,
    sample_index,
  ));

  let previous = film[pixel];
  film[pixel] = vec4f(previous.xyz, previous.w + 1.0);
}
