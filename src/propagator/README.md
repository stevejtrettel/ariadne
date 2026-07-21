# propagator/

**Bucket:** Is — Stage (the shared substrate) · **Status:** active (Stage 2)

The space light lives in — the only member of "Is" that both the light field
and the camera inhabit, forced to be separate because the scene and the
measurement do not import each other yet both need the space (doc 06 §2). Owns
`Point`, based `Tangent`, `Segment` (was `Germ`: a based tangent + length), and `Connection`:
whether two points connect (may fail or return a _set_), the spreading factor
|det A|, and the mechanics of displacing a point off a surface. Ambient
arithmetic lives here and nowhere above it.

Occupants in `spaces/` (euclidean now; s³/h³/numeric later) are interchangeable
and never imported by name from above.

Refs: doc 02 §4, doc 06 §2.
