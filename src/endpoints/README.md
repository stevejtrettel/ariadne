# endpoints/

**Bucket:** Is — splits by role (emitters → Light field, sensors → Camera) · **Status:** active (Stage 2; interfaces + census occupants built 2026-07-21)

The symmetric sampling pair. An emitter or sensor is a **radiometric role**
(emit / respond) layered on a **geometric carrier** (surface / curve / point /
none). Both are the same kind of object — a rule for producing rays: **pick a
spot, pick a direction, say how much** — with the transported quantity the only
difference (a light injects radiance, a camera injects importance; the
`from-light` / `from-camera` adjoint of design/11 §7).

The factorization is the contract, because the strategies consume the pieces
separately: a subpath start samples spot then direction; NEE samples the spot
only and connects; emissive-hit evaluates only. Each step is a
`DecomposedMeasure` — position in area measure (the carrier's, e.g.
`quadPositions` / `pointPositions`, doc 05 §2), direction on **based
`Tangent`s** in solid angle — with the spectral value beside the measure, the
materials layering exactly. Charts are private to each occupant (doc 02 §7:
frames optional — a flame has no normal): the area light works in its normal's
frame, the pinhole in its film frame, the point light in none. The value's
radiometric reading follows the position stratum: radiance over a smooth
position part, intensity for an atom (the delta collapse, design/11 §4).

Occupants: `emitters/` (area + point now; line, environment later) and
`sensors/` (pinhole now; thin-lens later). Which strategies reach a light
follows from which capabilities its carrier advertises (the capability ladder,
doc 05): the point light cannot be hit, so emissive-hit abstains and NEE covers
it exactly. Sensors carry a pose but never an occluding body (doc 03 §1).

Refs: doc 02 §7, doc 05, doc 06 §2, design/09 (the pinhole importance
derivation and emission conventions).
