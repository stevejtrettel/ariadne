# src/spectral — Hero-Wavelength Spectral Transport

The spectral half of the transport value: which wavelengths ride a path, how
they are sampled, and how spectral radiance becomes color. Decision doc:
`docs/design/04-spectral-transport.md`. Sources: `docs/references/spectral.md`.
Data: `data/cie/`, consumed through `parseCieCsv`.

## The mathematics

The rendering equation extends over wavelength; the estimator integrates over
path space × the visible domain [360, 830] nm. A path whose sampling geometry
never depends on wavelength is a valid transport path for _every_ wavelength,
so Ariadne transports four at once (Wilkie et al. 2014): one **hero** λ_h,
sampled at the sensor from the base block's `Wavelength` axis, and three
**companions** placed by rotation,

```
λ_j = ((λ_h − 360 + j·470/4) mod 470) + 360,   j = 1..3
```

so the set evenly covers the range whatever the hero. All directional sampling
uses the hero alone; companions ride the identical geometry passively, and only
their throughput lanes differ. The estimator weight is Wilkie's eq. 11
specialized to wavelength-independent path sampling: each lane divides by the
directional pdf times Σₖ p(λᵏ) — computed through the distribution seam
(`wavelengthPdfSum`) so neither a distribution swap nor future dispersion
bookkeeping touches the estimator.

## The conventions that make the bridge exact

- **f32-specified wavelengths, measured ulp bound.** `heroWavelength` and
  `pathWavelengths` are specified as f32 arithmetic (`Math.fround` on every
  step). The WGSL twin is _not_ bit-identical — experiment 003 measured it at
  ≤1 ulp (hero) / ≤2 ulp (rotation) on the primary device, and the parity
  suite gates those bounds. Harmless: every wavelength consumer is
  piecewise-linear-continuous, and stochastic decisions consume raw sample
  values (integer-derived, bit-exact per P1).
- **Sensor-frame labels.** Lanes are sensor-frame wavelengths. A
  wavelength-shifting propagator (gravitational redshift) transforms them to
  local wavelengths through its own contract (design/04); nothing in this
  module — and no call site — may assume local λ = sensor λ except through that
  seam. Milestone 1's propagator is Euclidean: the identity transformation.

## Seams, with their first occupants

- **Distribution** (`SpectralDistribution`): uniform now; the
  sech²-at-538 nm visible-sensitivity distribution used by both pbrt-v4 and
  Mitsuba 3 is the on-deck upgrade (closed forms in the references file). Its
  `pdf` runs over the full domain because the spectral MIS sum needs pdfs at
  companion wavelengths.
- **Sensor response** (`CieObserver` + `xyzContribution`): the CIE 1931 2°
  observer now; arbitrary tabulated sensor responses later, same shape.
- **Spectra as data** (`TabulatedSpectrum`): linear interpolation,
  clamp-to-edge outside the measured domain — the policies the `data/` READMEs
  defer to the spectrum type, fixed here visibly.

## Color pipeline

Per-lane weighted radiance → XYZ by integration against x̄ȳz̄ (1 nm table,
linear interpolation) → linear sRGB (IEC 61966-2-1 matrix, D65, no chromatic
adaptation — the Cornell light is tungsten-warm and is allowed to look it) →
gamma encoding at the film's edge. Out-of-gamut negatives are preserved until
encoding so nothing physical is lost mid-pipeline.
