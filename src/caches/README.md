# caches/  [RESERVED]

**Bucket:** Compute — transport caches · **Status:** reserved (trigger: VCM or guiding)

Scene-keyed, versioned, replay-compatible approximations of the light field used
to **guide** sampling — they never change the answer (variance only). The
coupling criterion (doc 06 §4) says these are loose and independent (different
queries — radius search vs directional pdf vs resample vs radiance lookup — and
never used together), so they will become **flat sibling folders** as each
arrives:

- `photon-map/` (VCM), `guiding/` (path guiding), `reservoir/` (ReSTIR),
  `radiance-cache/`.

This single placeholder records that plan. The shared versioning/scene-keying
contract lives in `path-record/`; several caches will draw their spatial index
from `accel/`.

Refs: doc 02 §15, doc 06 §4/§7.
