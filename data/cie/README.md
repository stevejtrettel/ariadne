# data/cie — CIE 1931 2° Standard Colorimetric Observer

The color matching functions x̄(λ), ȳ(λ), z̄(λ) that define the film's
spectral → XYZ conversion (design/04's sensor-response seam, first occupant).

## Files

- `CIE_xyz_1931_2deg.csv` — 471 rows: `wavelength_nm, xbar, ybar, zbar`, 360 to
  830 nm at 1 nm steps. Verbatim from the CIE's official download; no header row
  in the source, none added.

## Provenance

- **Source:** International Commission on Illumination (CIE),
  _Colour-matching functions of CIE 1931 standard colorimetric observer_,
  CIE 018:2019 data tables. https://cie.co.at/datatable/cie-1931-colour-matching-functions-2-degree-observer
  (file: https://files.cie.co.at/CIE_xyz_1931_2deg.csv)
- **DOI:** 10.25039/CIE.DS.xvudnb9b
- **Retrieved:** 2026-07-17.

## Notes for consumers

- The domain [360, 830] nm equals Ariadne's committed wavelength range
  (design/04) exactly — no extrapolation is ever needed for the matching
  functions.
- 1 nm resolution settles design/04's open constant on the fine side; the film
  conversion can subsample or interpolate as it pleases (a representational
  choice, measured if it ever matters).
