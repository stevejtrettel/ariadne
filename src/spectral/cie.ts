// Spectral radiance → color: integration against the CIE 1931 2° standard
// observer, then XYZ → linear sRGB. The film's sensor-response seam
// (design/04) with the CIE observer as first occupant; the matching-function
// table is data/cie/CIE_xyz_1931_2deg.csv (CIE 018:2019,
// DOI 10.25039/CIE.DS.xvudnb9b — provenance in data/cie/README.md).
//
// Quarried from first-attempt/src/spectral/cie.ts (verified by the first attempt suite)
// per docs/architecture/04-rewrite-plan.md §5.

import type { Spectral4 } from './spectrum';

export interface CieObserver {
  /** x̄, ȳ, z̄ at a wavelength, linearly interpolated from the 1 nm table. */
  at(lambda: number): [number, number, number];
}

/**
 * Parse the CIE CSV (no header; rows `wavelength,xbar,ybar,zbar` at 1 nm from
 * 360 to 830). Content, not a path, so Node and browser both work.
 */
export function parseCieCsv(content: string): CieObserver {
  const rows = content.trim().split('\n');
  const first = Number(rows[0]!.split(',')[0]);
  const xbar: number[] = [];
  const ybar: number[] = [];
  const zbar: number[] = [];
  for (const row of rows) {
    const cells = row.split(',').map(Number);
    xbar.push(cells[1]!);
    ybar.push(cells[2]!);
    zbar.push(cells[3]!);
  }
  const last = first + rows.length - 1;
  return {
    at(lambda: number): [number, number, number] {
      const clamped = Math.min(Math.max(lambda, first), last);
      const i = Math.min(Math.floor(clamped) - first, xbar.length - 2);
      const t = clamped - (first + i);
      return [
        xbar[i]! + t * (xbar[i + 1]! - xbar[i]!),
        ybar[i]! + t * (ybar[i + 1]! - ybar[i]!),
        zbar[i]! + t * (zbar[i + 1]! - zbar[i]!),
      ];
    },
  };
}

/**
 * The XYZ contribution of one path sample: per-lane weighted radiance
 * integrated against the matching functions. `weightedRadiance` must already
 * carry the full estimator weight (throughput, pdfs, spectral MIS — see the
 * estimator layer); this function only supplies x̄ȳz̄(λ).
 */
export function xyzContribution(
  observer: CieObserver,
  lambdas: readonly [number, number, number, number],
  weightedRadiance: Spectral4,
): [number, number, number] {
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < 4; i++) {
    const [xb, yb, zb] = observer.at(lambdas[i]!);
    x += xb * weightedRadiance[i]!;
    y += yb * weightedRadiance[i]!;
    z += zb * weightedRadiance[i]!;
  }
  return [x, y, z];
}

/**
 * XYZ → linear sRGB (D65), IEC 61966-2-1 matrix. No chromatic adaptation:
 * the Cornell light is tungsten-warm and renders warm, as the boring-standard
 * pipeline of design/04 intends. Values may be negative (out-of-gamut);
 * clamping is the encoder's job, not this function's.
 */
export function xyzToLinearSrgb(xyz: readonly [number, number, number]): [number, number, number] {
  const [x, y, z] = xyz;
  return [
    3.2406 * x - 1.5372 * y - 0.4986 * z,
    -0.9689 * x + 1.8758 * y + 0.0415 * z,
    0.0557 * x - 0.204 * y + 1.057 * z,
  ];
}

/** Linear → gamma-encoded sRGB component, clamped to [0, 1]. */
export function srgbEncode(linear: number): number {
  const c = Math.min(Math.max(linear, 0), 1);
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}
