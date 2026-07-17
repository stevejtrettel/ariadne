# src/endpoints — Sensors and Emitters

Where paths begin and end. A **domain module**: pure math, twinned CPU/GPU
(`endpoints.wgsl` arrives with the engine's math library; parity tier:
tolerance). Sensors and emitters share a folder deliberately: decision-space
question 9 (should they have symmetric position/direction operations?) gets a
shared home before it is ever asked.

Current census:

- **`PinholeCamera`** — the published Cornell parameterization (physical film
  size at focal distance). A delta endpoint in position and direction; the
  estimator treats the first hit like a hit after a specular bounce
  (unweighted emission, no NEE-side density).
- **`sampleQuadArea`** — uniform-by-area sampling of a quad emitter, density
  reported **in area measure**. Converting to solid angle is a measure
  conversion whose Jacobian the propagator supplies; the estimator composes
  the two. This module never does that arithmetic itself.
