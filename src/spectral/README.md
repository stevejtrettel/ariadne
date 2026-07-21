# spectral/ — the λ coordinate

Transport in Ariadne is spectral at bottom: a radiometric quantity is
a function of wavelength, of which RGB is a degenerate three-sample
case, never the foundation. This module owns the wavelength
coordinate — how λ is sampled, which lanes ride a path, how spectra
are represented as data, and how spectral radiance becomes color at
the film. Design authority: `docs/design/04-spectral-transport.md`.

## The mathematics

**Hero wavelengths (Wilkie et al. 2014).** Each path samples one hero
wavelength λ_h uniformly on the committed domain [360, 830] nm and
carries C = 4 lanes: the hero plus three companions placed by rotation
r_j(λ_h) = (λ_h − λ_min + (j/C)·λ̃) mod λ̃ + λ_min, so the set always
evenly covers the range. Spectral MIS over the rotated packet is the
balance heuristic over C shifted techniques (Wilkie eq. 11), computed
through the `SpectralDistribution` seam as Σₖ p(λᵏ) — never
hard-coded — so an importance-sampled distribution can replace the
uniform occupant without estimator changes. Lanes are **sensor-frame
labels** (design/04): a wavelength-shifting propagator transforms the
local wavelength elsewhere; nothing here assumes otherwise.

**Bit-identical wavelengths.** The map u → λ is f32-specified
(`Math.fround` at every step): the input u is f32-exact by the
sampling module's 24-bit convention, and keeping the wavelength
arithmetic in f32 means a table lookup can never straddle different
entries across the CPU/GPU bridge. The residual bound is measured, not
assumed: ≤1 ulp on the hero, ≤2 ulp after rotation (experiment 003,
device-stamped, re-measure on new hardware).

**Color.** The film's sensor-response seam: per-lane weighted radiance
integrated against the CIE 1931 2° observer (1 nm table,
`data/cie/`), XYZ → linear sRGB by the IEC 61966-2-1 matrix, no
chromatic adaptation — the deliberately boring standard pipeline.

## Contents

- `wavelengths.ts` — C, the domain, the f32-exact hero map and
  rotation.
- `distribution.ts` — the `SpectralDistribution` seam, the uniform
  occupant, the MIS denominator.
- `spectrum.ts` — `Spectral4` arithmetic; `Spectrum` as data
  (constant, tabulated with linear interpolation and clamp-to-edge);
  the CSV parser for the `data/` tables.
- `cie.ts` — the CIE observer, XYZ contribution, sRGB encoding.

Quarried from the verified first attempt implementation with citation
(doc 04 §5); pinned against it by `tests/spectral/first-attempt-parity.test.ts`.

## Named seams (not built)

- **Importance-sampled wavelength distribution** — behind
  `SpectralDistribution` (closed forms in docs/references/spectral.md).
- **Dispersion → collapse-to-hero** (design/04): companion pdfs go to
  zero, hero pdf divides by C, a flag bit records the collapse.
- **First chromatic medium** (doc 02 §15): per-lane free-flight pdfs
  fire this trigger before dispersion does — the carrier of `Density`
  migrates, a ledger entry, not a quiet edit.
- **WGSL twin** — lands with the engine stage under the parity
  harness.
