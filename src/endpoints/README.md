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
  (unweighted emission, no NEE-side density). Since design/09 it is also a
  _connectable_ endpoint: `connect(point, width, height)` is the exact
  inverse of `generateRay`'s forward map (ω → sx, sy → pixel) plus the
  importance W_e = fl²/(A_film·cos³θ) — a property of the camera alone, no
  pixel-grid knowledge; the light tracer's splat composes it with the
  propagator's 1/d². Decision-space question 9's symmetry is no longer
  hypothetical: sensors sample rays and evaluate connections, exactly as
  emitters sample points and evaluate emission.
- **`sampleQuadArea`** — uniform-by-area sampling of a quad emitter, density
  reported **in area measure**. Converting to solid angle is a measure
  conversion whose Jacobian the propagator supplies; the estimator composes
  the two. This module never does that arithmetic itself.
