# 05 — Scene occupants: the capability model

**Status:** Proposed (2026-07-20, written at the owner's direction after a
Stage-2 design conversation; awaiting the owner's read; not yet through the
review posture of `04-rewrite-plan.md` §8). This document argues **one
organizing principle** for Stage 2's world modules (`geometry/`,
`materials/`, `endpoints/`, `scene/`): every occupant of a scene is described
by which of three capabilities it provides, and a rendering strategy is
applicable to an occupant exactly when the occupant provides the capability
that strategy consumes. It generalizes doc 02 §7's emitter capability ladder
from emitters to **all** occupants, and folds materials and emitters onto the
single measure decomposition of doc 02 §3/§6.

It is **one thread** of Stage 2's design. The propagator contract, the
`ErrorBound`/offset currency (doc 02 §4/§5, doc 04 §7), and the scene's
representation (doc 03) are separate Stage-2 threads and are **not** settled
here — see Boundaries.

---

## 1. The one idea: three capabilities

Every occupant of a scene is described by which of three questions it can
answer. Each answers a distinct mathematical question, and none implies the
others:

1. **`intersect(germ) → Hit | null`** — *geometric presence.* "Can a
   trajectory land on me / am I in the way?" This is what places an occupant
   in **T** (doc 03 §1): it can be hit by a walk (the emissive-hit strategy)
   and it occludes shadow rays.
2. **`sample(u) → { x, pdf }` with a paired `pdf(x)`** — *sampleability.*
   "Produce a point or direction on me, with its density, without having to
   reach me by chance." This is what next-event estimation and subpath-starts
   consume.
3. **`evaluate(x, …) → value`** — *evaluability.* "Given a point or
   direction, what is my value here — emission L_e, sensor response W, or a
   scattering density?" This is what MIS and the hit-based strategies consume.

**Position: this is a *vocabulary*, not a supertype.** There is no single
`Occupant` interface carrying a dozen optional-and-usually-null methods, and
no class hierarchy (doc 02 §1, principle 6 — no frameworks). Each capability
is owned by the module whose mathematics it is (§5), and an occupant is a
*composition* that provides some subset. Capability presence is data; the
absence of a capability is a first-class, meaningful state (§4), not a hole to
apologize for.

## 2. Emitters and sensors are a radiometric role on a geometric carrier

The taxonomy of light types dissolves once emitters and sensors are read as
**a radiometric role layered on a geometric carrier**:

- **Carrier** — a piece of geometry the role sits on: a **surface** (2D), a
  **curve** (1D), a **point** (0D), or **none** (directional/environment;
  deferred — Boundaries). The carrier's *capabilities* are what determine
  which strategies can reach the light.
- **Role** — `emit` (evaluate L_e, optionally `sampleEmission` to start a
  light subpath) or `respond` (evaluate W, optionally `sampleRay`).

The consequences are structural, not aesthetic:

- **The area light occludes for free.** Its carrier is an ordinary
  intersectable surface sitting in the scene's geometry like any wall, so its
  own surface blocks shadow rays with no special case — the predecessor war
  story (doc 03 §1: "the area light is a quad whose own surface occludes
  shadow rays") is dissolved rather than remembered. E is coupled to T
  *through the shared carrier* (doc 03 §1), exactly as the pairing demands.
- **One NEE path.** Sample the carrier → evaluate the role → connect through
  the propagator, identical whether the carrier is a quad, a rod, or a point.
  No per-light-type branch — the one-writer discipline (doc 02 §9) purchased
  by making the carrier the interface.

**Position: carriers live in `geometry/`, even the degenerate ones.** A
point's or a curve's `sample` is trivial, but *sampling a position in a space*
is a geometry question, and it is per-space (doc 02 §5: a point in S³ samples
differently than in ℝ³). The radiometric role (`emit`/`respond`) lives in
`endpoints/`, layered on top. The cost is honest — you write a trivial
point-carrier and curve-carrier in `geometry/` — and it buys the single NEE
path above.

## 3. Materials and emitters are one decomposition seen from two sides

A material's scattering measure (doc 02 §6) and an emitter's emission measure
(doc 02 §7) are the *same object*: a `DecomposedMeasure` (doc 02 §3) — finitely
many **atoms**, finitely many **curves** with arclength densities, and an
**absolutely continuous** part with a density. The "kind" of a material or
light is simply which component it presents:

| Component | Material | Emitter (angular / positional) |
|---|---|---|
| **atom** (delta, categorical, no pdf) | mirror; specular dielectric branch | point-light position; laser direction |
| **curve** (arclength density) | ideal-fiber scattering | idealized line / tube light |
| **absolutely continuous** (real pdf) | diffuse | area light; environment map |

Two consequences worth stating:

- **Delta-ness is a computed fact, not a hand-set flag** (doc 02 §6): an
  occupant is delta in a component exactly when its absolutely-continuous part
  there is the zero measure. The material-level and endpoint-level "delta"
  booleans become derivations.
- **A directional light and a mirror are the same categorical citizen.** Both
  are a single atom on directions; both are served by the *same* `measure/`
  delta machinery (categorical, no fictional density, MIS weight 1 against any
  continuous competitor). The code carries **one** decomposition — evaluated on
  directions for materials and emitter *angular* emission, on positions for
  emitter *positional* emission — not separate "material" and "light"
  machineries for this.

The present census this must serve (verified in `first-attempt/`): materials are
diffuse/dielectric (`bsdf`) and mirror; the emitter is the quad area light;
the sensor is the camera (no body in the present census, doc 03 §1). The
point/laser/line cases above are named by the model and implemented when they
arrive — the curve part is present in the mathematics and empty in the current
census, exactly as doc 02 §6/§7 record.

## 4. Strategies name their capability; absence is honest abstention

A strategy is applicable to an occupant **iff** the occupant provides the
capability the strategy consumes:

- **emissive-hit** needs `intersect` + `evaluate`;
- **next-event estimation** needs `sample` + `evaluate`;
- **subpath-start** (light tracing, a BDPT light subpath) needs
  `sample`(Emission).

An occupant lacking a needed capability is **skipped by that strategy** —
unbiased, with more variance, never silently wrong. The canonical case: an
emissive occupant that can be hit and read but not sampled (an emissive SDF we
do not know how to importance-sample) is reached only by emissive-hit; NEE
abstains. If a stratum is reachable *only* through an abstaining strategy,
that is **named bias**, reported by the coverage clause — doc 00 §7's
incompleteness quarantine, doc 02 §7's honest-abstention rule. This is the
same "say zero honestly" discipline as a connection that fails or multiplies
(doc 02 §0/§4): a missing capability and an empty connection set are the same
kind of honest answer.

**One index further.** Capability presence may depend on the pair
(occupant, space): a form that can start a subpath in flat space may be unable
to in another geometry. The same abstention mechanism absorbs "not every
occupant works in every geometry" with **no new machinery** — the strategy set
adjusts itself to what each occupant advertises in the space it inhabits. The
concrete curved-space cases are Milestone-2's, deferred (Boundaries).

## 5. Placement (consistent with doc 04 §2)

- **`geometry/`** — carriers and their `intersect` / `sample` (surface, curve,
  point occupants, authored per space, doc 02 §5).
- **`materials/`** — the scattering `DecomposedMeasure`: `evaluate` / `sample`
  on directions, `TransportMode` live (doc 02 §6).
- **`endpoints/`** — the `emit` / `respond` roles, layered on a carrier
  (doc 02 §7).
- **`scene/`** — binds carriers + materials + roles into (T, E) (doc 03).

No fat `Occupant` supertype; composition, not hierarchy. The import DAG is
unchanged from doc 04 §2. The capability *presence* is the interface, and the
one-writer NEE path of §2 is the payoff the placement is chosen to enable.

## Boundaries

This document does **not**:

- build the directional / environment-light family, or decide **which light
  types exist in which geometry** — a Milestone-2 question with the propagator
  contract. (The governing fact, for the record: a shadow-casting directional
  light needs a source at the non-compact far end of each beam; the round S³
  has only closed geodesics, so no such light exists there — only localized
  emitters. Shadows are the defining test.)
- design the **path/subpath storage**, the frontier/log split, or the vertex
  vocabulary — those are determined by the walk and belong to Stage 3
  (`path-record/` and the executions). The operative notes to carry forward:
  store subpaths rather than reconstruct them (cheap — tens of MB tiled), a
  small fixed "current state" plus an optional visited-list, one shared
  vocabulary with per-execution layouts. Not built here.
- build any **bidirectional machinery** — its trigger is BDPT (doc 02 §14).
  The bottom owes it only a three-item checklist, all already present: a
  reverse scattering pdf (doc 02 §6 seam), symmetric endpoints (doc 02 §7),
  and the area↔solid-angle measure conversions (doc 02 §3/§4).
- settle the **propagator contract**, the **`ErrorBound`/offset currency**
  (doc 02 §4/§5, doc 04 §7), or the **scene's representation** (doc 03) — the
  other Stage-2 threads.
- write any **code**: argued before implementation, per house rule. The census
  it must serve is the flat scenes' occupants above.
