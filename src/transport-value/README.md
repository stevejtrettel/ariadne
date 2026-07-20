# transport-value/  [RESERVED]

> **⚠ Name provisional.** The owner flagged "transport-value" as a poor name; it
> is kept only for continuity with the transport-model overview. Candidates:
> `carried/`, `payload/`, `transport-weight/`. The name is deferred — the
> *concept* is what this folder reserves.

**Bucket:** Carry — the carried quantity (value structure) · **Status:** reserved (trigger: first additive component)

The compound weight a path carries: base spectral throughput (which *uses*
`spectral/`'s `Spectral4`) **plus** additive components switched on per profile —
optical/path length, polarization (Stokes state), differential components for
differentiable transport — and the algebra of how each transforms at a scatter.

Empty now, because today the carried weight is just a `Spectral4` folded by the
estimator's `β·f·cosθ/pdf`. Named early anyway because polarization retrofits
the *elementary* throughput type everywhere it is touched — the Mitsuba-2 lesson
(doc 04 §1): cross-cutting axes must have a home from day one.

Refs: overview/03 (transport value), doc 06 §7.
