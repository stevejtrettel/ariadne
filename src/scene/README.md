# scene/

**Bucket:** Is — Light field · **Status:** active (Stage 2)

Binds geometry + materials + emitters + the propagator into **(T, E)** —
exactly the data that determines the equilibrium light field L, no more. A plain
value: arrays of primitives (each with a bound material id), emitters, the
propagator binding, and stable integer id tables (identity kept separate from
provenance from day one). Names the propagator it inhabits; the driver threads
that into the walk. Authoring machinery (parsers, formats, editors) is out of
scope — that is `io/`.

Refs: doc 03.
