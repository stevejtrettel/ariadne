// The spectral module's mirror-test manifest (design/06: parity obligations
// are data, not bespoke probes). A factory because the tabulated cases need
// the measured data files, which the caller supplies as contents.

import type { MirrorSuite, MirrorTable } from '../probes/harness/parity';
import { pcg4d } from '../sampling';
import { parseCieCsv } from './cie';
import { uniformDistribution, wavelengthPdfSum } from './distribution';
import { parseSpectraCsv } from './spectrum';
import { heroWavelength, pathWavelengths } from './wavelengths';

/** The unit-sample grid for the f32-specified wavelength functions: every
 * 16-bit-grained value (dense coverage of the map's domain) plus a
 * deterministic pseudo-random set at full 24-bit grain (mantissa diversity —
 * the FMA question lives in the low bits) plus the exact endpoint
 * neighborhood. */
function unitSampleGrid(): number[] {
  const grid: number[] = [];
  for (let k = 0; k < 65536; k++) grid.push(k / 65536);
  for (let i = 0; i < 8192; i++) {
    const [a] = pcg4d(i, 0x5eed, 0x1ee7, 0xf00d);
    grid.push((a >>> 8) / 2 ** 24);
  }
  grid.push((2 ** 24 - 1) / 2 ** 24, (2 ** 24 - 2) / 2 ** 24, 1 / 2 ** 24, 0);
  return grid;
}

/** Wavelength grid for tabulated evaluation: knots, midpoints, off-grid
 * values, and out-of-domain clamps. */
function lambdaGrid(): number[] {
  const grid: number[] = [];
  for (let l = 350; l <= 840; l += 0.7) grid.push(l);
  for (let l = 400; l <= 700; l += 4) grid.push(l, l + 2); // Cornell knots + midpoints
  grid.push(360, 830, 359.999, 830.001);
  return grid;
}

export function spectralMirrorSuite(data: {
  spectralWgsl: string;
  reflectanceCsv: string;
  lightEmissionCsv: string;
  cieCsv: string;
}): MirrorSuite {
  const us = unitSampleGrid();
  const lambdas = lambdaGrid();

  // --- wavelength map cases (tier: exact — the f32-specified functions).
  const heroInputs = new Float32Array(us.length * 4);
  const heroExpected = new Float64Array(us.length * 4);
  const pathInputs = new Float32Array(us.length * 4);
  const pathExpected = new Float64Array(us.length * 4);
  us.forEach((u, i) => {
    heroInputs[i * 4] = u;
    heroExpected[i * 4] = heroWavelength(u);
    pathInputs[i * 4] = u;
    pathExpected.set(pathWavelengths(u), i * 4);
  });

  // --- pdf sum (tier: relative; f64 CPU vs f32 GPU arithmetic).
  const pdfExpected = new Float64Array(us.length * 4);
  us.forEach((u, i) => {
    pdfExpected[i * 4] = wavelengthPdfSum(uniformDistribution, u);
  });

  // --- tabulated spectra: pack white/green/red/light into one buffer per the
  // spectrum_data layout contract (wavelengths, then values, per table).
  const spectra = parseSpectraCsv(data.reflectanceCsv);
  const lightSpd = parseSpectraCsv(data.lightEmissionCsv).get('emission')!;
  const tables = [spectra.get('white')!, spectra.get('green')!, spectra.get('red')!, lightSpd];
  const packed: number[] = [];
  const descriptors: { offset: number; count: number }[] = [];
  for (const table of tables) {
    descriptors.push({ offset: packed.length, count: table.wavelengths.length });
    packed.push(...table.wavelengths, ...table.values);
  }
  const spectrumTable: MirrorTable = { binding: 1, data: new Float32Array(packed) };

  const spectrumCases: number[] = [];
  const spectrumTruth: number[] = [];
  tables.forEach((table, ti) => {
    const { offset, count } = descriptors[ti]!;
    for (const lambda of lambdas) {
      spectrumCases.push(lambda, offset, count, 0);
      spectrumTruth.push(table.at(lambda), 0, 0, 0);
    }
  });

  // --- CIE lookup: interleaved x̄ȳz̄ table, truth from the f64 parser.
  const observer = parseCieCsv(data.cieCsv);
  const cieInterleaved: number[] = [];
  for (let lambda = 360; lambda <= 830; lambda++) {
    cieInterleaved.push(...observer.at(lambda));
  }
  const cieTable: MirrorTable = { binding: 0, data: new Float32Array(cieInterleaved) };
  const cieInputs = new Float32Array(lambdas.length * 4);
  const cieExpected = new Float64Array(lambdas.length * 4);
  lambdas.forEach((lambda, i) => {
    cieInputs[i * 4] = lambda;
    cieExpected.set(observer.at(lambda), i * 4);
  });

  return {
    id: 'PAR-spectral',
    library: [data.spectralWgsl],
    cases: [
      {
        // Measured 2026-07-17 (experiment 003): not bit-exact — a bounded-ulp
        // twin. Mechanism consistent with FMA/fast-math evaluation but
        // unconfirmed (a bitcast barrier changed nothing). The bound is the
        // measured maximum, gated per device.
        name: 'hero_wavelength (f32-specified, measured ≤1 ulp)',
        tier: 'ulp',
        maxUlpBound: 1,
        wgslApply:
          'fn apply(in_base: u32, out_base: u32) { parity_out[out_base] = vec4f(hero_wavelength(parity_in[in_base].x), 0.0, 0.0, 0.0); }',
        inputs: heroInputs,
        expected: heroExpected,
      },
      {
        name: 'path_wavelengths (f32-specified, measured ≤2 ulp)',
        tier: 'ulp',
        maxUlpBound: 2,
        wgslApply:
          'fn apply(in_base: u32, out_base: u32) { parity_out[out_base] = path_wavelengths(parity_in[in_base].x); }',
        inputs: pathInputs,
        expected: pathExpected,
      },
      {
        name: 'wavelength_pdf_sum (uniform)',
        tier: 'relative',
        tolerance: 1e-6,
        wgslApply:
          'fn apply(in_base: u32, out_base: u32) { parity_out[out_base] = vec4f(wavelength_pdf_sum(parity_in[in_base].x), 0.0, 0.0, 0.0); }',
        inputs: heroInputs,
        expected: pdfExpected,
      },
      {
        name: 'spectrum_at (Cornell tables + light SPD)',
        tier: 'relative',
        tolerance: 1e-5,
        wgslApply:
          'fn apply(in_base: u32, out_base: u32) { let c = parity_in[in_base]; parity_out[out_base] = vec4f(spectrum_at(c.x, u32(c.y), u32(c.z)), 0.0, 0.0, 0.0); }',
        inputs: new Float32Array(spectrumCases),
        expected: new Float64Array(spectrumTruth),
        tables: [spectrumTable],
      },
      {
        name: 'cie_at (1 nm observer)',
        tier: 'relative',
        tolerance: 1e-5,
        wgslApply:
          'fn apply(in_base: u32, out_base: u32) { parity_out[out_base] = vec4f(cie_at(parity_in[in_base].x), 0.0); }',
        inputs: cieInputs,
        expected: cieExpected,
        tables: [cieTable],
      },
    ],
  };
}
