// WGSL twin of src/spectral (design/06 conventions: same names modulo case,
// same section order as the TS files; reviewable side by side).
//
// Tier notes: hero_wavelength / path_wavelengths are f32-specified on the CPU
// side; experiment 003 measured this compilation at ≤1 ulp (hero) / ≤2 ulp
// (rotation) from fround-by-fround CPU evaluation — a bounded-ulp twin, gated
// by the parity suite, not bit-exact (a bitcast barrier does not restore
// exactness; see the experiment). Spectrum and CIE evaluation are tolerance
// twins (the CPU computes in f64).
//
// Table bindings: this snippet owns @group(1) for spectral tables
// (provisional — revisited when the engine's bind-group plan lands with R0).
// Layout contracts:
//   cie_data:      471 entries × (x̄, ȳ, z̄) interleaved, 1 nm from 360.
//   spectrum_data: per table at (offset, count): wavelengths at
//                  [offset, offset+count), values at [offset+count, offset+2·count).

// ---- wavelengths.ts twin ----------------------------------------------------

const WAVELENGTH_COUNT: u32 = 4u;
const LAMBDA_MIN: f32 = 360.0;
const LAMBDA_MAX: f32 = 830.0;
const LAMBDA_RANGE: f32 = 470.0; // exact in f32
const LAMBDA_STRIDE: f32 = 117.5; // RANGE / COUNT, exact in f32

// The image is the closed interval [360, 830]: u within half an f32 ulp of 1
// rounds up to exactly 830 (documented endpoint behavior, design/04).
fn hero_wavelength(u: f32) -> f32 {
  return LAMBDA_MIN + u * LAMBDA_RANGE;
}

// Lane 0 is the hero; lanes 1–3 are rotations by j·(range/C) with wraparound
// (Wilkie et al. 2014, eq. 5). Lanes are sensor-frame labels (design/04).
fn path_wavelengths(u: f32) -> vec4f {
  let hero = hero_wavelength(u);
  var lanes = vec4f(hero);
  for (var j = 1u; j < WAVELENGTH_COUNT; j++) {
    var offset = (hero - LAMBDA_MIN) + f32(j) * LAMBDA_STRIDE;
    if (offset >= LAMBDA_RANGE) {
      offset = offset - LAMBDA_RANGE;
    }
    lanes[j] = LAMBDA_MIN + offset;
  }
  return lanes;
}

// ---- distribution.ts twin ---------------------------------------------------
// The uniform first occupant of the distribution seam. On the GPU the seam is
// a function swap at assembly time; the estimator contract (divide by the
// wavelength-pdf sum) is unchanged by any swap.

fn uniform_wavelength_pdf(lambda: f32) -> f32 {
  if (lambda >= LAMBDA_MIN && lambda <= LAMBDA_MAX) {
    return 1.0 / (LAMBDA_MAX - LAMBDA_MIN);
  }
  return 0.0;
}

// Σₖ p(λᵏ) over the path's wavelength set (Wilkie eq. 11 denominator,
// wavelength-independent path sampling — design/05).
fn wavelength_pdf_sum(u: f32) -> f32 {
  let lanes = path_wavelengths(u);
  var sum = 0.0;
  for (var j = 0u; j < WAVELENGTH_COUNT; j++) {
    sum = sum + uniform_wavelength_pdf(lanes[j]);
  }
  return sum;
}

// ---- spectrum.ts twin (TabulatedSpectrum.at) --------------------------------

@group(1) @binding(1) var<storage, read> spectrum_data: array<f32>;

// Piecewise-linear interpolation, clamp-to-edge outside the tabulated domain.
// Linear scan, mirroring the TS reference exactly (tables are ≤ 76 entries).
fn spectrum_at(lambda: f32, offset: u32, count: u32) -> f32 {
  if (lambda <= spectrum_data[offset]) {
    return spectrum_data[offset + count];
  }
  if (lambda >= spectrum_data[offset + count - 1u]) {
    return spectrum_data[offset + 2u * count - 1u];
  }
  var i = 1u;
  while (spectrum_data[offset + i] < lambda) {
    i = i + 1u;
  }
  let w0 = spectrum_data[offset + i - 1u];
  let w1 = spectrum_data[offset + i];
  let t = (lambda - w0) / (w1 - w0);
  let v0 = spectrum_data[offset + count + i - 1u];
  let v1 = spectrum_data[offset + count + i];
  return v0 + t * (v1 - v0);
}

// ---- cie.ts twin (CieObserver.at) -------------------------------------------

const CIE_FIRST: f32 = 360.0;
const CIE_LAST: f32 = 830.0;
const CIE_COUNT: u32 = 471u;

@group(1) @binding(0) var<storage, read> cie_data: array<f32>; // x̄ȳz̄ interleaved

// x̄, ȳ, z̄ at a wavelength, linearly interpolated from the 1 nm table.
fn cie_at(lambda: f32) -> vec3f {
  let clamped = clamp(lambda, CIE_FIRST, CIE_LAST);
  let i = min(u32(floor(clamped) - CIE_FIRST), CIE_COUNT - 2u);
  let t = clamped - (CIE_FIRST + f32(i));
  let base0 = 3u * i;
  let base1 = 3u * (i + 1u);
  return vec3f(
    cie_data[base0] + t * (cie_data[base1] - cie_data[base0]),
    cie_data[base0 + 1u] + t * (cie_data[base1 + 1u] - cie_data[base0 + 1u]),
    cie_data[base0 + 2u] + t * (cie_data[base1 + 2u] - cie_data[base0 + 2u]),
  );
}
