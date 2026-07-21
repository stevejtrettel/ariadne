// Hero-wavelength machinery: one hero sampled at the sensor, C−1 companions
// placed by rotation so the set always evenly covers the visible range
// (Wilkie et al. 2014, eq. 5 — see docs/design/04-spectral-transport.md and
// docs/references/spectral.md).
//
// Every arithmetic step here is an f32 operation (Math.fround), on purpose:
// the sample u is f32-exact by the sampling system's 24-bit convention, and
// keeping the derived wavelengths in f32 makes them bit-identical between this
// code and the WGSL mirror — a spectral table lookup can never straddle
// different entries across the CPU/GPU bridge. This is the "bit-identical
// wavelengths" convention of design/04, with the residual ulp bound measured
// in experiment 003 (≤1 ulp hero, ≤2 ulp after rotation, device-stamped).
//
// Quarried verbatim from first-attempt/src/spectral/wavelengths.ts (verified by the
// first attempt suite + exp 003) per docs/architecture/04-rewrite-plan.md §5; the
// wavelength map is an f32-specified decision input (design/06), so this
// arithmetic is pinned by the first attempt gate.

/** Number of wavelengths that ride one path. Unanimous prior art (design/04). */
export const WAVELENGTH_COUNT = 4;

/**
 * The wavelengths in flight on a path — the hero plus its companions (design/04).
 * Sized by `WAVELENGTH_COUNT`, not welded to 4 (design/04's C-is-a-named-constant
 * amendment); written as a 4-tuple while C = 4. Consumers (materials, endpoints)
 * evaluate their spectra at these to produce a `Spectral4`. Carries only the λ
 * while every material is non-dispersive; the dispersion carrier-migration seam
 * (doc 02 §3) is where it would grow companion pdfs.
 */
export type SpectralSample = readonly [number, number, number, number];

/** The committed spectral domain, equal to the CIE table domain (design/04). */
export const LAMBDA_MIN = 360;
export const LAMBDA_MAX = 830;

const RANGE = Math.fround(LAMBDA_MAX - LAMBDA_MIN); // 470, exact in f32
const STRIDE = Math.fround(RANGE / WAVELENGTH_COUNT); // 117.5, exact in f32

/**
 * The hero wavelength for a unit sample u ∈ [0, 1): the f32-exact map
 * λ_h = 360 + u·470. The image is the *closed* interval [360, 830]: u within
 * half an f32 ulp of 1 rounds up to exactly 830, and we accept that rather
 * than branch — the CIE table, the pdf, and the rotation all handle the
 * endpoint, and the WGSL mirror stays branch-identical. Lanes are
 * sensor-frame labels (design/04); under a wavelength-shifting propagator the
 * local wavelength is a propagator transformation of these, applied
 * elsewhere — never here.
 */
export function heroWavelength(u: number): number {
  return Math.fround(LAMBDA_MIN + Math.fround(u * RANGE));
}

/**
 * All four path wavelengths for a unit sample u: lane 0 is the hero, lanes
 * 1–3 are rotations by j·(range/C) with wraparound (Wilkie eq. 5).
 */
export function pathWavelengths(u: number): [number, number, number, number] {
  const hero = heroWavelength(u);
  const lanes: number[] = [hero];
  for (let j = 1; j < WAVELENGTH_COUNT; j++) {
    let offset = Math.fround(Math.fround(hero - LAMBDA_MIN) + Math.fround(j * STRIDE));
    if (offset >= RANGE) offset = Math.fround(offset - RANGE);
    lanes.push(Math.fround(LAMBDA_MIN + offset));
  }
  return lanes as [number, number, number, number];
}
