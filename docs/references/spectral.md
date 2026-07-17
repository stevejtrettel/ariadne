# References — Spectral Transport

Sources on hero-wavelength spectral sampling and spectral-to-color conversion,
plus the provenance of the project's spectral data assets.
Consulted for `docs/design/04-spectral-transport.md` (read 2026-07-17).

Data assets (full provenance in each `data/` folder README):

- **CIE 1931 2° standard observer** — CIE 018:2019 data tables,
  DOI 10.25039/CIE.DS.xvudnb9b, retrieved 2026-07-17 → `data/cie/`. The film's
  spectral→XYZ conversion (design/04); domain [360, 830] nm at 1 nm — exactly
  Ariadne's committed wavelength range.
- **Cornell Box measured scene data** — Cornell PCG,
  http://www.graphics.cornell.edu/online/box/data.html (via Internet Archive,
  retrieved 2026-07-17) → `data/cornell-box/`. Measured spectral reflectances
  (400–700 nm @ 4 nm), light SPD, camera, and measured-imperfect geometry; the
  milestone-1 validation scene.

- **Wilkie, Nawaz, Droske, Weidlich, Hanika 2014, "Hero Wavelength Spectral
  Sampling" (EGSR / CGF 33-4)** — https://doi.org/10.1111/cgf.12419 (PDF:
  https://cgg.mff.cuni.cz/~wilkie/Website/EGSR_14_files/WNDWH14HWSS.pdf)
  The founding technique, read in full. One **hero wavelength** is sampled per
  path and "all directional sampling is solely based on it"; C−1 companions are
  placed by the rotation (their eq. 5)
  $r_j(\lambda_h) = (\lambda_h - \lambda_{min} + \frac{j}{C}\tilde\lambda) \bmod \tilde\lambda + \lambda_{min}$,
  $\tilde\lambda = \lambda_{max} - \lambda_{min}$, so the set always evenly
  covers the visible range. Spectral MIS is the balance heuristic over the C
  "shifted techniques" (each wavelength treated as if it had been hero): lane j
  contributes $f(X,\lambda^j) / \sum_k p(\lambda^k)\,p(X\mid\lambda^k)$
  (their eq. 11), and this composes with NEE/BDPT/photon techniques by joint
  weights (their eq. 12). **C = 4 is an explicit engineering choice** (SIMD
  vectorization; "the original choice of 4 proved to be sufficient in
  practice"). Dispersion through Dirac interfaces makes the method "regress to
  single wavelength behaviour": hero-only paths keep the first channel, other
  contributions are blanked. Reported cost of the whole technique: 3–10% wall
  clock over single-wavelength transport, repaid by eliminating color noise.
- **pbrt-v4, "Representing Spectral Distributions"** —
  https://pbr-book.org/4ed/Radiometry,_Spectra,_and_Color/Representing_Spectral_Distributions
  The production shape of the same design: `NSpectrumSamples = 4`,
  `Lambda_min = 360`, `Lambda_max = 830`. `SampledWavelengths` carries parallel
  `lambda[]` / `pdf[]` arrays; `SampleUniform` places the hero by lerp and the
  companions by equal stride with wraparound (the Wilkie rotation);
  `SampleVisible` importance-samples the visible range (same sech² family as
  Mitsuba's, below). **`TerminateSecondary` is the dispersion collapse**:
  `pdf[i] = 0` for i > 0 and `pdf[0] /= NSpectrumSamples`. Design note echoed
  by our hot-record concerns: spectra and wavelengths are kept as separate lean
  types explicitly because GPU rendering handles "a few million" of them.
- **Mitsuba 3, `include/mitsuba/core/spectrum.h`** —
  https://github.com/mitsuba-renderer/mitsuba3/blob/master/include/mitsuba/core/spectrum.h
  Independent convergence on the same constants: `MI_CIE_MIN 360.f`,
  `MI_CIE_MAX 830.f`, 4 spectral samples by default, `sample_shifted` = the
  rotation placement. Contributes the **visible-sensitivity importance
  distribution in closed form** (our on-deck second occupant of the
  distribution seam): `sample_rgb_spectrum` maps
  $\lambda = 538 - \operatorname{atanh}(0.8569106254698279 - 1.8275019724092267\,u)\cdot 138.888\ldots$
  with pdf $p(\lambda) = 0.003939804229326285 / \cosh^2(0.0072(\lambda-538))$
  on [360, 830] and 0 outside.
