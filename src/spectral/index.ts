// Public surface of the spectral module. See README.md in this folder and
// docs/design/04-spectral-transport.md.

export {
  WAVELENGTH_COUNT,
  LAMBDA_MIN,
  LAMBDA_MAX,
  heroWavelength,
  pathWavelengths,
} from './wavelengths';
export type { SpectralSample } from './wavelengths';
export { uniformDistribution, wavelengthPdfSum } from './distribution';
export type { SpectralDistribution } from './distribution';
export {
  ConstantSpectrum,
  TabulatedSpectrum,
  parseSpectraCsv,
  spectral4,
  mulSpectral4,
  scaleSpectral4,
  maxSpectral4,
  evalSpectral4,
} from './spectrum';
export type { Spectrum, Spectral4 } from './spectrum';
export { parseCieCsv, xyzContribution, xyzToLinearSrgb, srgbEncode } from './cie';
export type { CieObserver } from './cie';
