// CIE conversion sanity against known colorimetric facts: table shape, the
// ȳ peak near 555 nm, the equal-energy white point E at x = y = 1/3, and
// round-trip facts of the sRGB matrix (E maps to warm-neutral, D65-ish XYZ
// maps to neutral). Data: data/cie/CIE_xyz_1931_2deg.csv (see its README).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCieCsv, xyzToLinearSrgb, srgbEncode, parseSpectraCsv } from '../../src/spectral';

const observer = parseCieCsv(readFileSync('data/cie/CIE_xyz_1931_2deg.csv', 'utf8'));

describe('spectral/cie', () => {
  it('interpolates the table: exact at tabulated rows, ȳ peaks at ~555 nm', () => {
    // First row of the file: 360, 0.0001299, 0.000003917, 0.0006061.
    const [x360, y360, z360] = observer.at(360);
    expect(x360).toBeCloseTo(0.0001299, 8);
    expect(y360).toBeCloseTo(0.000003917, 9);
    expect(z360).toBeCloseTo(0.0006061, 8);
    // Luminous efficiency peaks at 555 nm with ȳ ≈ 1.
    const y555 = observer.at(555)[1];
    expect(y555).toBeGreaterThan(0.99);
    for (const lambda of [450, 500, 600, 650]) {
      expect(observer.at(lambda)[1]).toBeLessThan(y555);
    }
  });

  it('equal-energy spectrum integrates to the E white point (x = y = 1/3)', () => {
    // Riemann sum of the matching functions over the full 1 nm table.
    let x = 0;
    let y = 0;
    let z = 0;
    for (let lambda = 360; lambda <= 830; lambda++) {
      const [xb, yb, zb] = observer.at(lambda);
      x += xb;
      y += yb;
      z += zb;
    }
    const sum = x + y + z;
    expect(x / sum).toBeCloseTo(1 / 3, 3);
    expect(y / sum).toBeCloseTo(1 / 3, 3);
  });

  it('sRGB matrix maps D65 white to neutral rgb', () => {
    // D65 white point in XYZ (Y = 1): (0.95047, 1.0, 1.08883).
    const [r, g, b] = xyzToLinearSrgb([0.95047, 1.0, 1.08883]);
    expect(r).toBeCloseTo(1, 2);
    expect(g).toBeCloseTo(1, 2);
    expect(b).toBeCloseTo(1, 2);
  });

  it('gamma encoding clamps and is monotone', () => {
    expect(srgbEncode(-1)).toBe(0);
    expect(srgbEncode(2)).toBeCloseTo(1, 12);
    expect(srgbEncode(0.5)).toBeGreaterThan(srgbEncode(0.25));
  });

  it('reads the Cornell reflectances through the same CSV shape', () => {
    const spectra = parseSpectraCsv(readFileSync('data/cornell-box/reflectance.csv', 'utf8'));
    const white = spectra.get('white')!;
    const green = spectra.get('green')!;
    const red = spectra.get('red')!;
    // Values straight from the measured table.
    expect(white.at(400)).toBeCloseTo(0.343, 6);
    expect(red.at(700)).toBeCloseTo(0.642, 6);
    // Interpolation between 400 and 404 at 402.
    expect(white.at(402)).toBeCloseTo((0.343 + 0.445) / 2, 6);
    // Clamp-to-edge outside the measured domain (the documented policy).
    expect(white.at(360)).toBeCloseTo(0.343, 6);
    expect(green.at(830)).toBeCloseTo(green.at(700), 6);
    // The colors are what they claim: green peaks mid-band, red at long λ.
    expect(green.at(520)).toBeGreaterThan(green.at(650));
    expect(red.at(650)).toBeGreaterThan(red.at(500));
  });
});
