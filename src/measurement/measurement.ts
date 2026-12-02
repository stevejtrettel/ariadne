// The measurement: the questions asked of the light field (design/13) —
// I_j = ⟨W_j, L⟩ with the family W_j factored as one continuous sensor ×
// one grid × one filter. Pure description: no storage, no randomness. The
// film (executions/definition/) remembers; the two meet only through the
// pixel index. A measurement edit invalidates exactly its own film
// (doc 03 §1's reset discipline, held as a border fact).
//
// The grid is the ONE writer of film discreteness (design/13 §5): its two
// maps are the asking direction (`filmPoint`, PT: pixel + the two film axes
// → a filter-importance-sampled film point, weight 1) and the
// answering-backwards direction (`cover`, LT splats: film point → the pixels
// whose footprints cover it, with normalized filter weights). Both derive
// from the same profile — which is what makes the Stage-4 PT/LT equality
// gate under the tent filter the seam's end-to-end proof.

import type { FilmPoint, Sensor } from '../endpoints';
import type { Spectral4, SpectralSample } from '../spectral';
import type { FilterProfile } from './filter';

/** The questions: plain description, owns nothing that accumulates. */
export interface Measurement {
  readonly sensor: Sensor;
  /** The grid — the only pixel counts in the system. */
  readonly width: number;
  readonly height: number;
  readonly filter: FilterProfile;
}

/** A pixel address on the grid. Row-major index = y·width + x; y counts
 * bottom→up, matching film v (design/13 §5). */
export interface Pixel {
  readonly x: number;
  readonly y: number;
}

/** One quantum of answer, from any estimator to any film (design/13 §6) —
 * the ENTIRE interface between answering and remembering. */
export interface Contribution {
  /** Row-major pixel index on the measurement's grid. */
  readonly pixel: number;
  /** The sample's spectral answer (already filter-weighted where a splat
   * required it; weight 1 for filter-importance-sampled camera samples). */
  readonly value: Spectral4;
  readonly λ: SpectralSample;
  /** The spectral MIS denominator Σₖ p(λᵏ) (wavelengthPdfSum, design/04) —
   * the film's per-sample wavelength division. */
  readonly wavelengthPdf: number;
}

export function pixelIndex(m: Measurement, p: Pixel): number {
  return p.y * m.width + p.x;
}

/** The clipped footprint of pixel-center coordinate `c` (pixel units) on an
 * axis of `n` pixels: offsets keeping c + t inside [0, n], ∩ [−r, r]. */
function clip(c: number, n: number, r: number): { lo: number; hi: number } {
  return { lo: Math.max(-r, -c), hi: Math.min(r, n - c) };
}

/**
 * The asking direction: a filter-importance-sampled film point for pixel `p`
 * from the two film axes (weight 1 — design/13 §2). Box reproduces the first
 * attempt's uniform-in-cell jitter bit-for-bit.
 */
export function filmPoint(m: Measurement, p: Pixel, u2: readonly [number, number]): FilmPoint {
  const f = m.filter;
  const cx = p.x + 0.5;
  const cy = p.y + 0.5;
  const bx = clip(cx, m.width, f.radius);
  const by = clip(cy, m.height, f.radius);
  return {
    u: (cx + f.sample(bx.lo, bx.hi, u2[0])) / m.width,
    v: (cy + f.sample(by.lo, by.hi, u2[1])) / m.height,
  };
}

/**
 * The answering-backwards direction: every pixel whose footprint covers the
 * film point, with its normalized filter weight f_j(u)/F_j (F_j the pixel's
 * clipped mass). Box: exactly one entry, weight 1. Interior tents: the
 * partition-of-unity witness (weights sum to 1).
 */
export function cover(
  m: Measurement,
  film: FilmPoint,
): readonly { readonly pixel: number; readonly weight: number }[] {
  const f = m.filter;
  const x = film.u * m.width; // the film point in pixel units
  const y = film.v * m.height;
  const out: { pixel: number; weight: number }[] = [];
  // Pixels whose center is within `radius` of the point, per axis.
  const x0 = Math.max(0, Math.ceil(x - 0.5 - f.radius));
  const x1 = Math.min(m.width - 1, Math.floor(x - 0.5 + f.radius));
  const y0 = Math.max(0, Math.ceil(y - 0.5 - f.radius));
  const y1 = Math.min(m.height - 1, Math.floor(y - 0.5 + f.radius));
  for (let py = y0; py <= y1; py++) {
    const cy = py + 0.5;
    const by = clip(cy, m.height, f.radius);
    const wy = f.density(y - cy) / f.mass(by.lo, by.hi);
    if (wy === 0) continue;
    for (let px = x0; px <= x1; px++) {
      const cx = px + 0.5;
      const bx = clip(cx, m.width, f.radius);
      const wx = f.density(x - cx) / f.mass(bx.lo, bx.hi);
      if (wx === 0) continue;
      out.push({ pixel: py * m.width + px, weight: wx * wy });
    }
  }
  return out;
}
