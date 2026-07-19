# 03 — The scene: a first-class home for the world description

**Status:** Proposed (2026-07-20, written at the owner's direction after
the handoff; awaiting the owner's read). This is the design document the
zero-inheritance directive demanded and the charter never wrote: the
scene — the world description, one of the two top-level inputs of any
renderer — had no home anywhere in the architecture, a fact verified in
code (the POC keeps it in `reference/scene.ts` and the engine imports it
across the execution boundary, `src/engine/scene-pack.ts:24`) and caught
by the owner with one question after seven adversarial reviews missed
it. This document gives the scene its home as a design decision, not an
inheritance. Companion: `04-rewrite-plan.md` places the module in the
eventual tree.

**Scope rule, from the owner's words:** the scene's *representation and
placement* are in scope. Authoring *machinery* — parsers, file formats,
scene compilers, editors — is out of scope "for a long long time."
Nothing here forecloses it; nothing here builds it.

---

## 1. What a scene is, mathematically

The measurement is I_j = ∫ f_j dμ over path space. Everything in that
integral that is *about the world* — as opposed to about how we sample
it, or about which space light moves through — is the scene:

- **the support of the domain**: where events can happen — the
  geometry, as surfaces (later: media regions) embedded in the
  propagator's space;
- **the local factors of the integrand**: emission L_e at emitting
  surfaces, scattering f_s at material surfaces, sensor response W_e at
  sensors — each bound to the piece of geometry where it applies.

The predecessor's strategy taxonomy said this in four words: *"Scene
defines (T,E) — the world, exactly"* (docs/references/
glsl-tracer-lessons.md; experience evidence, adopted here because the
mathematics agrees with it). The scene is the *specimen* the laboratory
examines. Techniques, estimators, policies, seeds, films, and record
layouts are all *not* the scene: they are the instrument, and the
dividing rule is that changing the specimen changes the integral,
while changing the instrument changes only how the integral is
estimated. (The one deliberate consequence, inherited from the
predecessor's taxonomy as a theorem rather than a habit: a scene edit
mid-accumulation mixes samples of different integrals — reset is
mandatory. An instrument edit is not obliged to reset, per its own
certificate.)

**Sensors are in the scene.** The charter's load-bearing sentence — the
camera is the last factor *inside* the integrand, and pixel index j
appears in W_e and nowhere else — decides this. Emitters and sensors
are symmetric citizens of `endpoints/`; a world description that
included lamps but not cameras would break the symmetry for no reason
the mathematics recognizes. Which sensor a given render drives (when
scenes eventually carry several) is a driver parameter — an instrument
choice — but the sensors themselves, with their poses and responses,
are specimen.

## 2. The propagator relationship: the scene inhabits a space

A scene's positions are `Point`s and its orientations are based
`Tangent`s — opaque, propagator-exported types (charter principle 4).
A quad's corner in Euclidean ℝ³ and a great-2-sphere's pole in S³ are
not interchangeable data; a scene is authored *in* a space, and its
coordinate data is meaningless without it.

Position taken: **the scene names the propagator it inhabits** — a
`Scene` carries a reference to the propagator whose space its points
live in — while the walk keeps its explicit propagator parameter
exactly as the charter's reviewed interface has it
(`sampleSubpath(scene, propagator, …)`, doc 02 §9). The driver threads
`scene.propagator` into that parameter. The pairing is a coherence
obligation stated here once: passing a scene to any operation with a
propagator other than its own is undefined, and the one writer of that
binding is the scene itself. This keeps principle 5 (bindings are
parameters — the cure for the POC's module-scope
`const propagator = euclidean`) without opening the desync the
one-writer rule exists to close: there is exactly one place a
scene/propagator pairing is asserted.

What this deliberately does *not* claim: that one scene renders under
many propagators. The defining bet is that the *machinery* — walk,
estimators, materials, endpoints — is propagator-generic; a *specimen*
is authored in one space. (The K → 0 curvature-family gate of doc 00 §8
compares one propagator family against another *on scenes authored for
each*; it needs coordinate compatibility of the sn_K family, not
scene-level propagator swapping.)

## 3. Identity: stable names are part of the contract

Three consumers force stable identity on scene objects, none of them
authoring tools:

1. **The microscope.** Fork-protocol comparands include "which
   primitive was hit"; a comparison between two executions is only
   meaningful if `primId` means the same object on both sides, across
   runs, forever.
2. **Replay.** A path is a pure function of (sample coordinate,
   versioned auxiliary state) — *given the scene*. The scene is part of
   the replay context, so scene identity must be stable under
   serialization and rebuild.
3. **The future parameter surface.** Differentiable transport and scene
   editing (both envelope, both refused-with-trigger in doc 02 §14)
   need "the roughness of *this* material" to be a stable address.
   Mitsuba 3 solves this with scene-parameter traversal
   (mitsuba.readthedocs.io, developer guide); the seam is named here so
   the trigger can fire without a re-homing.

Position taken, applying the predecessor's lesson 11 (its material
names became accidentally load-bearing — record-key sort order leaked
into dispatch order, bytes, and witness digests): **identity and
provenance are separate name spaces from day one.** Every primitive,
material, endpoint, and (later) medium region carries an explicit
integer id assigned at construction, stable under re-serialization,
never derived from name sorting, insertion order of unrelated objects,
or packing layout. Human-readable names are provenance — labels for
people, never keys for machinery. Engine-side packed indices are a
*representation* of ids (the pack map lives with the packer, in the
engine), and the id → packed-index map is recorded so instruments can
translate back.

## 4. Representation: plain data over occupant references

A `Scene` is a plain value: arrays of primitives (each a geometry
occupant with a bound material id), an array of endpoints, the
propagator binding, and the id tables of §3. Constructed by ordinary
TypeScript functions over the checked-in data files (`data/cornell-box/`,
`data/cie/` — measured Cornell geometry, reflectances, emission; the
POC's `buildCornellBox`/`buildBallOnPlane` are the quarry, their
computations copied with citation where verified, their file placement
not carried). No class hierarchy, no scene graph, no registry, no
schema system — each of those is an adjudicated refusal with a trigger
in doc 02 §14, and the scene module adds no new machinery beyond the
value and its constructors.

Both executions consume the same `Scene` value. The reference walks it
directly. The engine *packs* it — flattening into GPU buffers is a
representation decision (layouts, quantization, buffer budgets) that
belongs to the engine (`scene-pack` machinery), governed by measured
decisions, downstream of the scene and never upstream: nothing in
`scene/` knows packing exists.

## 5. Placement in the tree

`scene/` sits **above the domain modules** (it references geometry
occupants, materials, endpoints, and the propagator — it is a binding
of occupants into a world) and **below `path-record/`, `estimator/`,
and both executions** (everything that samples, records, or renders
consumes the specimen). It imports downward only; neither execution
owns it; the DAG rule that the POC violated (`engine → reference`
for the `Scene` type) is dissolved by construction rather than
patched. The full tree context is `04-rewrite-plan.md` §2.

## 6. Prior art, consulted for this decision

- **PBRT-v4** keeps `scene.{h,cpp}` at top level with `parser` as a
  *separate* top-level module (github.com/mmp/pbrt-v4, `src/pbrt/`) —
  independent precedent for exactly this split: the world description
  is core vocabulary; reading it from files is detachable machinery.
- **Mitsuba 3**'s scene is an instantiation of plugins with stable
  parameter identity exposed via traversal
  (mitsuba.readthedocs.io/en/stable/src/developer_guide.html) — the
  precedent for §3's future parameter surface, and for the scene as a
  *binding of occupants* rather than a data format.
- **Falcor** owns scene representation in its core library with
  GPU-resident packing separated from the logical scene
  (github.com/NVIDIAGameWorks/Falcor) — precedent for §4's
  scene-vs-pack split.
- **The non-Euclidean line** (Novello et al. 2020, arXiv:2003.11133;
  GeoViS/Motion4D) authors scenes against a specific geometry with
  objects defined in local frames — precedent for §2's "a specimen is
  authored in one space."

## Boundaries

This document does not: design file formats, parsers, compilers, or
any authoring surface (out of scope by owner directive); decide
multi-sensor selection machinery (driver parameter; machinery waits
for the second sensor, per the second-occupant rule); design instancing,
meshes, BVHs, or media regions (envelope — they join `geometry/` and
`media/` as occupants and the scene's arrays extend, additions-only);
or specify engine packing layouts (measured decisions, owned by the
engine). The stated limit of §2 — no scene-level propagator swapping —
is a limit of this document's claims, not a proven impossibility;
revisiting it requires a design doc with a concrete occupant.
