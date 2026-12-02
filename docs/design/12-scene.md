# 12 — The scene value: binding the world, written by one hand

**Status:** Proposed (2026-07-22, written at the owner's direction after the
Stage-2 scene walkthrough; §2/§3 revised the same day per the owner's review —
both directions of the binding are LISTED in the value, coherence validated —
awaiting the owner's read; the code follows on approval, per doc 04 §7's
"design argued in a doc before code"). This document settles the Stage-2
**scene** thread: the concrete shape of the `Scene` value, the
**shape↔carrier↔role binding** that docs 03 and 05 promised but did not
specify ("E is coupled to T through the shared carrier," doc 05 §2 — the *how*
was a genuine gap, owner-confirmed 2026-07-21), the identity discipline in
code, and the derived machinery. It builds on doc 03 (the scene's home, its
(T, E) criterion, the ids-not-names rule) and doc 05 (the capability model);
it does not reopen them. It also records one **owner amendment to
doc 03 §4** (§6).

---

## 0. The governing principle: the scene is compiled output

Owner directive (2026-07-22): Ariadne will eventually have a **compiler**
stage that produces the verbose scene description from human input. What this
document designs is the *background layer* — the compilation **target** — so
it is judged as compiled output, never as an authoring surface:

- **verbose-but-clear wins every tie.** Every binding is spelled out as an
  explicit statement; compiled output has no defaults, no inference, no sugar.
- **stable integer ids are the symbol table** (doc 03 §3), present in the data
  before the compiler exists.
- **convenience constructors are refused here.** Anything that "saves typing"
  by inferring a fact belongs to the far-future compiler, out of scope by the
  owner's doc 03 scope rule and this directive together.

## 1. What must be bound, and the failure the binding prevents

One physical object — the census case is the Cornell light — is held by three
modules as three values:

1. its **shape** (`geometry/`): intersectable, sits in T, occludes shadow rays
   like any wall;
2. its **carrier position measure** (`geometry/`): `quadPositions`, the
   pick-a-spot rule NEE and subpath starts consume;
3. its **role** (`endpoints/`): the emitter that turns spots into emission.

Nothing below the scene links these; `quad(v…)` and `quadPositions(v…)` are
independent values that merely happen to be built from the same four corners.
Two strategies depend on the link agreeing, in opposite directions:

- **emissive-hit** walks T → E: "the walk landed on primitive 7 — does it
  glow, and with which emitter?"
- **NEE / subpath starts** walk E → T: "I sampled a spot from this emitter —
  the very same surface must be the one that occludes, including the light's
  own quad" (the doc 03 §1 war story, dissolved only if the two sides are the
  same object).

The scene is *defined* to be the one place where "these are the same object"
is said. The design question is how to say it so the two sides can never
drift apart.

## 2. Position: declare once in the input; list both in the value; validate

The one-writer rule (doc 02 §9) applies to the **source**, not the output. In
compiled output (§0), redundancy is not a hazard but the point — an object
file carries its symbol table precomputed, because the consumer should not
re-derive what the compiler already knew. Three statements, one per layer:

**Declared once — in the constructor's input.** The coupling enters the system
as one statement per emitter: *"this light sits on primitive `k`"* (an id), or
*"on nothing"* for the point light — it has no presence in T (it cannot be hit
and does not occlude), and the capability model already makes that abstention
honest (doc 05 §4). Nothing else, anywhere, declares the coupling.

**Listed twice — in the value.** The one constructor emits both directions as
plain listed data: the emitter entry carries its `carrier` id (E → T, what NEE
trusts), and the scene carries the `emitterOf` table, primId → emitter
(T → E, what emissive-hit consults). Both were written at one site from the
one declaration — one writer, two explicit statements, which is exactly what
the verbose layer is for: a consumer reads either direction directly off the
data, computing nothing.

**Validated always.** Redundant compiled data is kept honest by a checker,
not by hope: the scene validator asserts the table is precisely the carrier
declarations, inverted — run at construction and available to any consumer of
a scene it did not construct (a future deserializer, a hand-edited value). A
scene that fails the check is rejected loudly, never walked.

**The corners are written once.** The scene constructor is the single site
that builds the shape *and* the carrier measure from the same authored vertex
data. The light you sample and the surface that blocks shadow rays cannot be
two slightly different quads, because there is only one set of numbers.

## 3. The `Scene` value

Plain data over occupant values (doc 03 §4): arrays, explicit integer ids, the
propagator binding. Stated as the record shapes the code will carry:

```ts
export type PrimId = number;    // stable integer ids (doc 03 §3) — the future
export type MaterialId = number; // compiler's symbol table, present from day 1
export type EmitterId = number;

/** One thing in T: an intersectable shape wearing a material. */
export interface Primitive {
  readonly id: PrimId;
  readonly shape: Shape;
  readonly materialId: MaterialId;
}

/** One source in E: a role, plus the E → T direction of the binding, listed
 * (§2 — the input's one declaration, written into the value). */
export interface SceneEmitter {
  readonly id: EmitterId;
  readonly emitter: Emitter;
  /** "I sit on primitive k" — or nothing (a point light has no T-presence). */
  readonly carrier: PrimId | null;
}

/** The world, exactly: (T, E) + the space it inhabits (doc 03 §1/§2). */
export interface Scene {
  readonly propagator: Propagator;    // doc 03 §2's coherence obligation, one writer
  readonly primitives: readonly Primitive[];
  readonly materials: readonly Material[];  // indexed by MaterialId
  readonly emitters: readonly SceneEmitter[];
  /** The T → E direction, listed (§2): emitterOf[primId] = the emitter sitting
   * on that primitive, or null. Redundant with the carrier declarations BY
   * DESIGN (compiled output lists both directions); the validator holds the
   * two coherent, and emissive-hit reads this directly. */
  readonly emitterOf: readonly (EmitterId | null)[];
}
```

No sensor anywhere in it (doc 03 §1 — the measurement is the sibling). Names
of things, when humans want them, are provenance kept beside the scene, never
keys inside it (doc 03 §3).

**Identity in code.** Ids are explicit fields, and the constructor **checks**
`primitives[i].id === i` (likewise materials, emitters) — identity is stated
in the data *and* enforced against position, so the id → index map every
consumer needs is the identity now, by checked invariant rather than silent
assumption. When a future serialization or pack layer reorders storage, the
recorded ids stay fixed and the map becomes explicit there (doc 03 §3's
pack-map discipline); nothing downstream renumbers.

## 4. Facts in the value, machinery beside it

The line between §3's listed fields and everything else is principled, not
habitual: a **statement of fact** — plain data a human reads line by line, the
kind of thing the future compiler emits — belongs *in* the value (`emitterOf`
is one, which is why §2 lists it); **machinery** — a representation choice
with internals — is built *from* the value and lives beside it (doc 03 §4
already puts representations downstream of the scene).

One piece of machinery is owed at construction: **the aggregate** —
`bvhAggregate(primitives in id order)`. The aggregate stamps `primId` = its
input index (geometry's contract); building it in id order is precisely what
makes the stamped `primId` *equal* the scene's id. That equality is the
microscope's and replay's identity requirement (doc 03 §3), so `scene/` owns
this derivation: it encodes an agreement the scene itself declared.

Consumers receive `{ scene, aggregate }` from one constructor call — every
fact is in `scene`, readable; the aggregate is its intersection machinery.
The reference walks these directly; the engine's packed twin is a stage-5
representation decision downstream of them (doc 03 §4), invisible here.

## 5. The census scene, and what "from data" means

The first occupant is the measured Cornell box. The owner's line
(2026-07-22), superseding doc 03 §4's quarry clause (§6):

- **the measurements are data, and data is copied**: the geometry, the
  reflectance spectra, and the light's emission in `data/cornell-box/` (with
  `data/cie/` beside them) are looked-up physical measurements with their own
  provenance README — they are the source of truth and move into the scene
  unchanged;
- **the code is never copied**: the constructor that turns those files into a
  `Scene` — ids, primitives, the light's carrier declaration — is written
  fresh against this document's records, derived from the data and the math.
  `first-attempt/`'s builders are at most a labeled cross-check of *values*
  (a disagreement is a finding, doc 04 §7), never a source of structure.

## 6. Amendment to doc 03 §4 (owner-adjudicated 2026-07-22)

Doc 03 §4 reads: *"the POC's `buildCornellBox`/`buildBallOnPlane` are the
quarry, their computations copied with citation where verified."* The owner
overrules the clause: **nothing is quarried from `first-attempt/`** — the
split is exactly §5's (measured *data*: copied; *code*: written fresh). Doc 03
carries an amendment note pointing here; its every other position (the (T, E)
criterion, sensors-out, ids-not-names, plain-data representation, placement)
is untouched and this document builds on them.

## 7. Prior art, consulted for this decision and interrogated

- **pbrt-v4** holds the coupling in both directions, as mutual references: its
  `GeometricPrimitive` holds shape, material, and an `areaLight` member, and
  the `DiffuseAreaLight` holds the `Shape` it emits from
  (pbr-book.org/4ed/Primitives_and_Intersection_Acceleration/
  Primitive_Interface_and_Geometric_Primitives;
  pbr-book.org/3ed-2018/Light_Sources/Area_Lights). Interrogated: we agree
  with the both-directions *presence* — its safety condition is a single
  constructing hand, which pbrt has (its parser) and we have (the one
  constructor, later the compiler). What we do not import: the directions as
  live object *pointers* set by convention with no coherence check — ours are
  plain-data ids (doc 03 §3/§4) held coherent by an explicit validator (§2),
  because our value must also survive hands that are *not* the constructor
  (deserialization, editing — both ledgered futures).
- **Mitsuba 3** — the closest match to §2's three layers: the coupling is
  *authored* exactly once (an area emitter nested inside its shape, "turning
  a geometric object into an emitter":
  mitsuba.readthedocs.io/en/stable/src/key_topics/scene_format.html; …/
  generated/plugins_emitters.html), and load time then materializes both
  directions (`Shape::emitter()` / the light's `shape()`,
  mitsuba-renderer.org/api/classmitsuba_1_1_shape.html). Declared once,
  listed twice — independent corroboration, again with pointers where ours
  stay ids.
- **Both** bind the light to a fat `Shape` carrying `Sample`/`pdf` methods —
  the exact supertype doc 05 §1 was written to reject. Our binding ties
  *three* values (shape, carrier measure, role), which is why §2's single
  construction site matters more here than in either reference.
- **Falcor** compiles emissive geometry into a derived `LightCollection`
  (github.com/NVIDIAGameWorks/Falcor) — production precedent for emitting the
  T → E table at scene-build time, already cited by doc 03 for the scene/pack
  split.

## 8. Verification (with the code, doc 04 §7)

- **The coherence validator (the point of the module — §2's third layer):**
  over any `Scene` value: `emitterOf` is precisely the carrier declarations
  inverted (every emitter with carrier `k` appears at entry `k`, a
  carrier-less emitter appears nowhere, no entry names anything else), ids
  match positions (§3), and every declared carrier id exists. Run at
  construction; rerun on any scene the constructor did not build.
- **Identity witness:** intersecting a ray aimed at each primitive returns a
  hit whose `primId` equals that primitive's declared id (the aggregate/id
  agreement of §4, checked, not assumed).
- **Coupling witness (corners written once):** a spot sampled from the area
  light's carrier, intersected back along a ray aimed at it, lands on the
  *declared carrier primitive* within the stated error bounds — the sampled
  light and the occluding surface are provably the same object.
- **Data witnesses:** loaded Cornell values spot-checked against the cited
  measurements in `data/cornell-box/` (wavelengths, a reflectance value, a
  vertex), independent of any first-attempt number; first-attempt agreement
  run once as a labeled cross-check, disagreements filed as findings.

## Boundaries

This document does not: build the compiler or any authoring surface (the §0
directive names it and defers it); design meshes, instancing, or media
regions (envelope — additions-only array extensions, doc 03 boundaries);
build `LightSelect` machinery (the axis stays reserved; the census has one
light — trigger unchanged, doc 02 §7); design the measurement's film binding
(Stage 3, doc 03 §1); specify engine packing (stage 5, doc 03 §4); or reopen
doc 03's settled positions (§6 amends one clause, on the owner's word, and
nothing else).
