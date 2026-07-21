// Spectra as data: tabulated measured curves (the Cornell reflectances and
// light SPD) and constants, evaluated at arbitrary wavelengths. Policies that
// the data folders deliberately left to the spectrum type are fixed here,
// visibly: linear interpolation between tabulated points, clamp-to-edge
// outside the measured domain (data/cornell-box/README.md).
//
// Quarried from first-attempt/src/spectral/spectrum.ts (verified by the first attempt
// suite) per docs/architecture/04-rewrite-plan.md §5.

import { WAVELENGTH_COUNT } from './wavelengths';

/** Radiometric values at the path's four wavelengths. */
export type Spectral4 = [number, number, number, number];

export function spectral4(value: number): Spectral4 {
  return [value, value, value, value];
}

export function mulSpectral4(a: Spectral4, b: Spectral4): Spectral4 {
  return [a[0] * b[0], a[1] * b[1], a[2] * b[2], a[3] * b[3]];
}

export function scaleSpectral4(a: Spectral4, s: number): Spectral4 {
  return [a[0] * s, a[1] * s, a[2] * s, a[3] * s];
}

export function maxSpectral4(a: Spectral4): number {
  return Math.max(a[0], a[1], a[2], a[3]);
}

/** A spectral curve evaluable at any wavelength (nm). */
export interface Spectrum {
  at(lambda: number): number;
}

export class ConstantSpectrum implements Spectrum {
  constructor(readonly value: number) {}
  at(): number {
    return this.value;
  }
}

/**
 * Piecewise-linear interpolation of tabulated (wavelength, value) points,
 * clamp-to-edge outside the tabulated domain. Wavelengths must be ascending.
 */
export class TabulatedSpectrum implements Spectrum {
  constructor(
    readonly wavelengths: readonly number[],
    readonly values: readonly number[],
  ) {
    if (wavelengths.length !== values.length || wavelengths.length < 2) {
      throw new Error('TabulatedSpectrum needs matching wavelength/value arrays, length ≥ 2');
    }
  }

  at(lambda: number): number {
    const ws = this.wavelengths;
    const vs = this.values;
    if (lambda <= ws[0]!) return vs[0]!;
    if (lambda >= ws[ws.length - 1]!) return vs[vs.length - 1]!;
    // Tables here are tiny (≤ 76 entries); linear scan keeps this obviously
    // correct, which is the reference's job.
    let i = 1;
    while (ws[i]! < lambda) i++;
    const t = (lambda - ws[i - 1]!) / (ws[i]! - ws[i - 1]!);
    return vs[i - 1]! + t * (vs[i]! - vs[i - 1]!);
  }
}

/** Evaluate a spectrum at all four path wavelengths. */
export function evalSpectral4(
  spectrum: Spectrum,
  lambdas: readonly [number, number, number, number],
): Spectral4 {
  const out = new Array<number>(WAVELENGTH_COUNT);
  for (let i = 0; i < WAVELENGTH_COUNT; i++) out[i] = spectrum.at(lambdas[i]!);
  return out as unknown as Spectral4;
}

/**
 * Parse a two-or-more-column CSV with a header row (`wavelength_nm,...`) into
 * one TabulatedSpectrum per value column — the shape of the data/ CSVs. The
 * caller supplies file *content*, not a path, so the same parser serves Node
 * tests and the browser (Vite `?raw` imports).
 */
export function parseSpectraCsv(content: string): Map<string, TabulatedSpectrum> {
  const lines = content.trim().split('\n');
  const header = lines[0]!.split(',');
  const columns = header.slice(1).map(() => [] as number[]);
  const wavelengths: number[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(',').map(Number);
    wavelengths.push(cells[0]!);
    for (let c = 0; c < columns.length; c++) columns[c]!.push(cells[c + 1]!);
  }
  const spectra = new Map<string, TabulatedSpectrum>();
  header.slice(1).forEach((name, c) => {
    spectra.set(name.trim(), new TabulatedSpectrum(wavelengths, columns[c]!));
  });
  return spectra;
}
