// WGSL mirror of src/sampling — must stay bit-identical to the TypeScript
// implementation (verified by probe P1; see docs/design/02-platform-probes.md).
//
// pcg4d adapted from Jarzynski & Olano, "Hash Functions for GPU Rendering",
// JCGT 9(3), 2020, https://jcgt.org/published/0009/03/02/ (listing for pcg4d).

fn pcg4d(v_in: vec4u) -> vec4u {
  var v = v_in * 1664525u + 1013904223u;
  v.x += v.y * v.w;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v.w += v.y * v.z;
  v ^= v >> vec4u(16u);
  v.x += v.y * v.w;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v.w += v.y * v.z;
  return v;
}

// Top 24 bits -> [0,1). Exactly representable in f32; bit-identical to the
// f64 CPU side by construction. See src/sampling/pcg4d.ts (u32ToUnitF32).
fn unit_from_u32(u: u32) -> f32 {
  return f32(u >> 8u) * 0x1p-24;
}

// Mirrors HashProvider's cached seed decorrelation (src/sampling/provider.ts).
fn sample_seed_mix(seed: u32) -> u32 {
  return pcg4d(vec4u(seed, 0x9e3779b9u, 0x85ebca6bu, 0xc2b2ae35u)).x;
}

// The generator: value at one axis of primary sample space for one sample key.
// seed_mix is sample_seed_mix(seed), computed once per render.
fn sample_value(pixel_x: u32, pixel_y: u32, sample_index: u32, axis: u32, seed_mix: u32) -> f32 {
  return unit_from_u32(pcg4d(vec4u(pixel_x, pixel_y, sample_index, axis ^ seed_mix)).x);
}

// ---- dimensions.ts twin -----------------------------------------------------
// The addressing scheme: axis = pure function of (block, slot), never of path
// history. Constants verified behaviorally against the TS registry (design/06:
// behavior, not source text). Integer arithmetic — bit-exact tier.

const BASE_SIZE: u32 = 8u;
const BOUNCE_STRIDE: u32 = 16u;

// BaseSlot
const SLOT_FILM_X: u32 = 0u;
const SLOT_FILM_Y: u32 = 1u;
const SLOT_WAVELENGTH: u32 = 2u;
const SLOT_LENS_U: u32 = 3u;
const SLOT_LENS_V: u32 = 4u;
const SLOT_TIME: u32 = 5u;

// BounceSlot
const SLOT_BSDF_LOBE: u32 = 0u;
const SLOT_BSDF_U: u32 = 1u;
const SLOT_BSDF_V: u32 = 2u;
const SLOT_LIGHT_SELECT: u32 = 3u;
const SLOT_LIGHT_U: u32 = 4u;
const SLOT_LIGHT_V: u32 = 5u;
const SLOT_ROULETTE: u32 = 6u;

fn base_axis(slot: u32) -> u32 {
  return slot;
}

fn bounce_axis(bounce: u32, slot: u32) -> u32 {
  return BASE_SIZE + bounce * BOUNCE_STRIDE + slot;
}
