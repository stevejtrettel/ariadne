# scene/

**Bucket:** Is — Light field · **Status:** built (Stage 2, design/12)

Binds geometry + materials + emitters + the propagator into **(T, E)** —
exactly the data that determines the equilibrium light field L, no more. The
value is **compiled output** (design/12 §0): plain listed data, explicit
integer ids checked against position, every binding an explicit statement.
Names the propagator it inhabits; the driver threads that into the walk.

The shape↔carrier↔role coupling is _declared once_ in the constructor's input
("this light sits on primitive k" / nothing), _listed twice_ in the value
(the emitter's `carrier` id and the `emitterOf` table — redundant by design),
and _validated_ coherent (`validateScene`, rerun on any value the constructor
did not build). Facts live in the value; machinery — the aggregate, built in
id order so its stamped `primId` equals the declared id — lives beside it.

Occupants (`cornell.ts`): the four census scenes, built fresh from
`data/cornell-box/` (measurements copied, code never — doc 03 §4 as amended) —
`cornellBox(files, propagator, variant)` with `variant` ∈ blocks / spheres /
glass (stated explicitly, never defaulted), and `ballOnPlane` (the open-sky
smoke test). Sphere placements, the mirror's 0.9, glass η = 1.5, and
`LIGHT_DROP` are **authored choices** carried forward verbatim from the
milestone-1 scene plan (provenance in the file header) so Stage-3 transcripts
compare like scenes. A recorded data fact: the measured ceiling and lamp are
exactly coplanar at y = 548.8; the assembled scenes lower the lamp by
`LIGHT_DROP = 0.05` — an assembly choice, not a data edit — and the witness
pins both the fact and the resolution.
Authoring machinery (parsers, formats, editors) is out of scope — the future
compiler's job (`io/` holds only file-content parsing helpers).

Refs: doc 03, design/12.
