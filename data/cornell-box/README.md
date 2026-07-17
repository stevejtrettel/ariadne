# data/cornell-box — The Cornell Box (measured scene data)

The milestone-1 validation scene. The Cornell box is the right first scene for a
spectral renderer because it is a **spectral dataset**: the wall paints'
reflectances and the light's emission were physically measured, so rendering it
exercises real spectral transport (the red/green color bleed is honest
wavelength-space arithmetic, not lifted RGB), and published reference imagery
exists to compare against. Per the milestone-1 scene plan, the two diffuse blocks
may be swapped for spheres (one diffuse, one mirror) in the slice's primary
configuration — the block geometry is kept here regardless, both because it is
the canonical dataset and because the classic configuration is the one with
reference images.

## Files

- `reflectance.csv` — `wavelength_nm, white, green, red`: 76 rows, 400–700 nm at
  4 nm. Lambertian reflectance of the white surfaces, green (right) wall, and
  red (left) wall.
- `light-emission.csv` — `wavelength_nm, emission`: 4 points (400/500/600/700 nm).
  The source states the light also has constant reflectance 0.78. Emission units
  are not stated by the source (arbitrary radiance scale); exposure is therefore
  a renderer-side normalization choice.
- `geometry.json` — every surface as named quads with material labels, vertices
  verbatim (floor, light, ceiling, back/right/left walls, short and tall blocks —
  5 quads each). The geometry was measured from the physical box, so surfaces are
  deliberately **not** perfectly perpendicular; do not "fix" them. The source's
  "holes (for disc. mesh)" entries are omitted (they support a discretized-mesh
  variant, not the scene itself).
- `camera.json` — position (278, 273, −800), direction +z, up +y, focal length
  0.035, film 0.025 × 0.025 (units as published: a pinhole-style camera
  specification in meters, scene coordinates in mm-scale units).

## Extraction

`reflectance.csv`, `light-emission.csv`, `geometry.json`, and `camera.json` were
extracted **mechanically** from the archived source page (regex table parsing
with row-count and quad-count assertions, spot-checked against the page; run
2026-07-17). No values were hand-transcribed.

## Provenance

- **Source:** Cornell University Program of Computer Graphics, "Cornell Box
  Data," http://www.graphics.cornell.edu/online/box/data.html (page last updated
  2005-02-02). The live graphics.cornell.edu site has been reorganized and no
  longer serves this page; it was retrieved 2026-07-17 via the Internet Archive,
  where it remains available:
  https://web.archive.org/web/2022id_/http://www.graphics.cornell.edu/online/box/data.html
- The box and its measurements originate with the Cornell PCG's physically-based
  rendering research (Goral et al. 1984 and successors).

## Notes for consumers

- **Wavelength coverage:** reflectances span 400–700 nm; Ariadne's committed
  range is [360, 830] nm (design/04). Evaluation outside the measured domain
  needs an extension policy — clamp-to-edge is the default candidate — chosen
  and documented where the spectrum type is built, not silently in a lookup.
- The light emission is 4 coarse points; interpolation policy (linear) likewise
  belongs to the spectrum type, stated explicitly.
- Right wall is green, left wall is red, in the source's coordinate frame
  (camera at z = −800 looking toward +z).
