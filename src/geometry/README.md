# geometry/

**Bucket:** Is — Light field · **Status:** active (Stage 2)

The loci where events happen: shapes (per-space occupants in `shapes/`),
intersection, position sampling, and the surface frame — the _only_
ambient↔local crossing point. A location on a carrier is one vocabulary
whether a ray found it or a sampler drew it (`CarrierPoint`; a hit extends it
with the ray-relative facts), and it states its facts once, not re-derived:
its position-error bound and orientation — the normal, when the carrier has
one (a point honestly has none, doc 02 §7). Sampling a position on a carrier
is geometry's, per space (doc 05 §2 — `quadPositions` uniform-by-area,
`pointPositions` the atom); the direction warps and the chart→Tangent crossing
(`directions.ts`) have their one writer here. Intersection goes through an
`accel/` aggregate from the start, never bolted on later. Shapes are authored
per space (a sphere in S³ is a different formula than in ℝ³).

Refs: doc 02 §5, doc 05, doc 06 §2.
