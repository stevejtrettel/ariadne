# geometry/

**Bucket:** Is — Light field · **Status:** active (Stage 2)

The loci where events happen: shapes (per-space occupants in `shapes/`),
intersection, and the surface frame at a hit — the _only_ ambient↔local
crossing point. The hit states its facts once, not re-derived: its
position-error bound (`Hit.positionError`) and orientation (which side was
struck). Intersection goes through an `accel/` aggregate from the start, never
bolted on later. Shapes are authored per space (a sphere in S³ is a different
formula than in ℝ³).

Refs: doc 02 §5, doc 05, doc 06 §2.
