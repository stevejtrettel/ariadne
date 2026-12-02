# endpoints/emitters/

Emitter occupants (the `emit` role on a carrier): **area** (quad) and **point**
(both built, Stage 2); **line/tube, environment/directional** later. The face
is three questions — `position()` / `direction(at)` / `emitted(at, w)` — with
directions as based `Tangent`s and charts private to each occupant.

The two census occupants are the two position strata in the flesh: the area
light is smooth (density 1/A, cosine direction, value = radiance, power
π·A·L_e), the point light is an atom (categorical position, uniform-sphere
direction, value = **intensity** — the position delta collapses radiance's
per-area, design/11 §4 — power 4π·I). Which strategies reach an emitter follows
from its carrier's capabilities — NEE needs `sample`, emissive-hit needs
`intersect` (the capability ladder, doc 05): the point light cannot be hit, so
emissive-hit abstains and NEE covers it exactly, with no pdf and MIS weight 1
(a delta is categorical). Directional / environment lights exist only where the
geometry supports them (doc 06 §7).
