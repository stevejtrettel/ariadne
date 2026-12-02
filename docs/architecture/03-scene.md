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

**Amended 2026-07-20 after the owner's review of the first draft:**
the sensors-in-scene position was argued down and reversed. The scene
is (T, E) — the determinant of the light field; the sensor lives in
the **measurement**, the scene's separate sibling (§1). The owner's
adjudication, verbatim: "The light field is a first rate concept, as
is the measurement. But they are separate." Revised on purpose, per
house rule.

**Amended 2026-07-22 (owner adjudication; details in design/12 §5–§6):**
§4's quarry clause ("the POC's `buildCornellBox`/`buildBallOnPlane`
are the quarry, their computations copied with citation where
verified") is **overruled**. The split is: the looked-up
*measurements* in `data/` are data and are copied; the *code* that
brings them into the system is never quarried — written fresh for
this architecture, with the first attempt at most a labeled
cross-check of values.

**Scope rule, from the owner's words:** the scene's *representation and
placement* are in scope. Authoring *machinery* — parsers, file formats,
scene compilers, editors — is out of scope "for a long long time."
Nothing here forecloses it; nothing here builds it.

---

## 1. What a scene is, mathematically

Write the measurement as a pairing: I_j = ⟨W_j, L⟩, where
L = (I − T)⁻¹E is the equilibrium radiance field. The scene is
**exactly the data that determines L** — no more:

- **T, the transport side**: where events can happen and what happens
  there — the geometry, as surfaces (later: media regions) embedded in
  the propagator's space, with its scattering bound;
- **E, the emission**: the sources, bound to the geometry that
  carries them.

The predecessor's strategy taxonomy said this in four words: *"Scene
defines (T,E) — the world, exactly"* (docs/references/
glsl-tracer-lessons.md), and its four-way container split — scene /
measurement / estimator / view — is the precedent this document now
follows all the way. The scene is the *specimen* the laboratory
examines; estimators, policies, seeds, and record layouts are the
instrument.

**Sensors are not in the scene.** (Owner-reviewed reversal of this
document's first draft, which bundled them on an integrand-membership
argument that proves too much — by that criterion the propagator and
the estimator's machinery would be "scene" too, and the word would
stop cutting.) The criterion that actually cuts is the pairing above:
**the light field depends on T and E and on no sensor.** A sensor in
the present census has no body, occludes nothing, and appears in no
intersection test — it is a *functional* evaluated against L. Emitters
are the opposite: made of world-stuff (the area light is a quad whose
own surface occludes shadow rays — a predecessor war story). E is
coupled to T through shared geometry; W is coupled to nothing.

The **measurement** is the scene's sibling, not its member: a sensor
(pose + response W_j) with its film binding. The pixel index j lives
in W_j and nowhere else (doc 02 §0), so "the image" is a family of
functionals paired against one scene's field, and the four nouns each
have one home: the scene owns (T, E), the measurement owns W_j, the
estimator owns how the pairing is evaluated, the film owns
accumulation. The consequences are operational, not aesthetic:

- **Reuse.** Everything learnable from transport alone — guiding
  caches, photon maps, radiance caches — is a function of the scene
  and valid across all measurements, as a structural fact rather than
  a convention.
- **Reset discipline, with its sharp boundary.** A scene edit changes
  L and invalidates every film everywhere (mid-accumulation it mixes
  samples of different integrals — reset mandatory). A measurement
  edit invalidates exactly its own film. An estimator edit resets
  nothing, per its own certificate.
- **The envelope splits cleanly.** A future physical camera divides
  into a body (scene geometry, in T) and a response (measurement);
  transient rendering bins W by path time — still a functional of L.

None of this touches the *interface* symmetry of `endpoints/`:
`Emitter` and `Sensor` remain symmetric sampling citizens (doc 02 §7)
and the walk's `EndpointStart` is unchanged. Container membership and
interface symmetry are different questions — the first draft's error
was deducing the former from the latter.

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

The measurement inherits the same obligation: its sensor has a pose —
`Point`s and `Tangent`s of the same space the scene inhabits — so a
(scene, measurement) pairing is coherent only when both are authored
against the scene's propagator. One writer for the pairing: the
driver that binds them.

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
material, emitter, and (later) medium region carries an explicit
integer id assigned at construction, stable under re-serialization,
never derived from name sorting, insertion order of unrelated objects,
or packing layout. Sensors carry the same discipline inside the
measurement object — a different id space, because they are a
different container (§1). Human-readable names are provenance — labels for
people, never keys for machinery. Engine-side packed indices are a
*representation* of ids (the pack map lives with the packer, in the
engine), and the id → packed-index map is recorded so instruments can
translate back.

## 4. Representation: plain data over occupant references

A `Scene` is a plain value: arrays of primitives (each a geometry
occupant with a bound material id), an array of emitters, the
propagator binding, and the id tables of §3. A `Measurement` is a
smaller plain value beside it: a sensor occupant and its film binding.
The driver pairs them — `render(scene, measurement, policy, seed)` —
and that pairing site is the one writer of the §2 coherence
obligation. Constructed by ordinary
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
occupants, materials, emitters, and the propagator — it is a binding
of occupants into a world) and **below `path-record/`, `estimator/`,
and both executions** (everything that samples, records, or renders
consumes the specimen). `measurement/` is its sibling module at the
same level: it binds a sensor occupant (from `endpoints/`) to a film
description, imports downward only, and neither module imports the
other — the separateness of §1 held as a DAG fact. Neither execution
owns either; the rule the POC violated (`engine → reference` for the
`Scene` type) is dissolved by construction rather than patched. The
full tree context is `04-rewrite-plan.md` §2.

## 6. Prior art, consulted for this decision

- **PBRT-v4** keeps `scene.{h,cpp}` at top level with `parser` as a
  *separate* top-level module (github.com/mmp/pbrt-v4, `src/pbrt/`) —
  independent precedent for exactly this split: the world description
  is core vocabulary; reading it from files is detachable machinery.
  At the code level its wavefront integrator holds camera, film, and
  the scene aggregate as *sibling members* — the scene/measurement
  split of §1, even though pbrt's scene *files* bundle the camera
  (authoring convenience, out of our scope).
- **Mitsuba 3**'s scene is an instantiation of plugins with stable
  parameter identity exposed via traversal
  (mitsuba.readthedocs.io/en/stable/src/developer_guide.html) — the
  precedent for §3's future parameter surface, and for the scene as a
  *binding of occupants* rather than a data format. Its render call
  selects a sensor per render (`render(scene, sensor=k)`) — the
  measurement chosen at pairing time, as §4 has it.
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
any authoring surface (out of scope by owner directive); design the
measurement's film semantics (doc 02 §10 — accumulation is a property
of the estimator×film pair, owned where it was); design instancing,
meshes, BVHs, or media regions (envelope — they join `geometry/` and
`media/` as occupants and the scene's arrays extend, additions-only);
or specify engine packing layouts (measured decisions, owned by the
engine). The first draft's multi-sensor-selection question dissolved
under the amendment: sensors were never a scene array, so there is no
selection machinery to design — a measurement names its sensor. The stated limit of §2 — no scene-level propagator swapping —
is a limit of this document's claims, not a proven impossibility;
revisiting it requires a design doc with a concrete occupant.
