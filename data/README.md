# data/

Measured and standardized datasets the renderer consumes — the project's data
assets, as distinct from code (`src/`) and documentation (`docs/`). Every dataset
here is **verbatim from a canonical source**, with provenance (source, retrieval
date, citation) recorded in its folder's README and an annotated entry in
`docs/references/`. Nothing in this tree is hand-edited; any transformation from
the source format is done mechanically and described in the folder README.

Contents:

- `cie/` — the CIE 1931 2° standard colorimetric observer (color matching
  functions), from the CIE's official data tables. Consumed by the film's
  spectral → XYZ conversion (design/04).
- `cornell-box/` — the Cornell box scene data: measured spectral reflectances,
  light emission spectrum, camera, and measured geometry. The milestone-1
  validation scene (spectral-native, with published reference imagery).
