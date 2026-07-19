# 03 — Review round 1: five charged reviews of the rebuild charter, adjudicated

**Status:** Record (2026-07-19/20). Doc 02 was attacked by five
independent fresh-context reviews, each with a specific charge and
controlled materials: a **clean-room redesign** (worldview + design docs
+ code, no access to docs/architecture/ — the registered-prediction
experiment), a **BDPT paper-port**, a **participating-media paper-port**,
a **deletion pass**, and a **mathematical-fidelity referee** (which
verified doc 00's S³ formulas by direct computation before grading).
This document is the adjudication: every finding with a verdict, the
convergence map, the resolution, and the owner calls. **The §16
stopping rule is not met** — multiple findings change interfaces — so
doc 02 will be revised (round 2) once the owner calls below are made.

Headline: **zero findings of wrong mathematics** (the referee endorsed
every doc-00 formula it attacked, including the three it recomputed by
hand), and one repeated shape across all serious findings: *the
mathematics of doc 00 is more refined than doc 02's types expressed.*
The vocabulary held; the sketches take the damage — which is what
sketches are for.

---

## 1. The prediction audit (clean-room)

Registered before the run: *converges on domain taxonomy + twin
discipline; diverges where our work was novel — the estimator middle
layer, germ identity, the quarantine, the experiment surface.*

- **Confirmed:** domain taxonomy, twin discipline, chart-local
  scattering (independently stated as a lint rule: "materials ⊥
  propagator, mutually forbidden"), measure-branded densities with
  propagator-minted Jacobians, symmetric endpoints, deterministic
  set-valued connect with capability declarations, branch identity as
  part of path identity (their `BranchId` ≈ our germ, weakened to an
  index).
- **Refuted, informatively:** the clean-room **independently derived
  the technique/estimator middle layer** — generate + evaluable density
  + coverage declaration, MIS combiners, estimators as data. An
  uncontexted instance re-derived the missing middle of the tower from
  the worldview alone. The layer is forced by the problem, not invented
  by our conversation.
- **Also informative:** it did *not* derive the experiment bench or the
  measurement-channels module, and it independently concluded
  **refactor, not rebuild** — both corroborating the deletion pass.

## 2. The convergence map

Findings hit independently by ≥2 reviewers (the strongest evidence
class this process produces):

| Finding | Reviewers | Verdict |
|---|---|---|
| `densityAt` has the wrong domain/measure (path-domain area-product, not per-vertex solid angle; volume measure for media; per-lane once chromatic) | BDPT F1 · math B3 · media F1 · media F5 | **Confirmed, breaking** |
| Parallel-tree rebuild unjustified; this is a staged refactor | deletion · clean-room | **Confirmed — recommend reversal** (owner call 1) |
| The estimator middle layer is real | clean-room (derived it) vs deletion (defer its interface) — resolved in §3A | **Both right at different times** |
| Endpoints lack evaluable densities | BDPT F3 · media F2 (measure/frame generalization) | **Confirmed — name the seam with its member list now** |
| Owned/contended is keyed on the wrong noun (channel vs estimator×film) | deletion · BDPT F6 · clean-room (film specs per engine plan) | **Confirmed — measurement/ module deleted** |
| Measure brands need an algebra, not just a type | math B1 · clean-room (`Jacobian<From,To>` minted by propagator, `convert`) | **Confirmed — adopt the closed operation set, as a small file** |
| Bench not derived / not earned | deletion · clean-room (absent) | **Confirmed — parameters now, bench at BDPT** |

## 3. Adjudicated verdicts by theme

### A. The technique-density obligation — the round's central finding

Three reviewers, four findings, one defect: doc 02's
`ConnectionStrategy.densityAt(ctx, germ) → Density<'solid-angle'> | null`
encodes the PT/LT special case. The math referee named the enabling
lemma doc 02 silently used: **shared-prefix cancellation** (per-vertex
solid-angle ratios are a valid common measure *only* when comparands
share the entire prefix and the germ) — hypotheses that BDPT's (s,t)
fans violate by construction, media violate by measure (volume), and
chromatic media violate by spectral lane. Meanwhile the math referee's
B4 showed the single `null` conflates two different zeros (unfound germ
→ variance; off-stratum delta abstention → bias where sole coverage),
and BDPT's F2 showed `atVertex(ctx)` structurally cannot host a
two-subpath join; media's F6 showed volumetric strategies anchor on
*segments*, not vertices.

**Resolution — the three-way synthesis (clean-room proves the layer,
deletion times the interface, ports dictate its shape):**

1. **Now:** `estimator/` exists with the earned pieces only — the
   factored walk (`sampleSubpath`), `mis.ts` (heuristics + the algebra
   property test), `contribution.ts` (two present occupants), and the
   two thin estimator compositions with their connection logic inline.
   No uniform `ConnectionStrategy` interface, no `EstimatorDescription`
   struct — LT cannot exercise them, so "settling" them against today's
   occupants settles nothing (deletion pass, upheld).
2. **The constraints ledger (§4)** binds the future interface's shape:
   every port finding about strategies is recorded as a design input
   for the BDPT-era interface, so deferral loses nothing.
3. **At BDPT:** the interface is built once, correctly — path-domain,
   per-vertex canonical-measure (area|volume) per-lane densities;
   kind-discriminated attempt input (at-vertex | at-segment | join);
   tagged zeros (`offStratum` vs `unfound`); the clean-room's
   derived-certificate design supplies the correctness accounting.

### B. Rebuild → staged refactor (owner call 1, with a recommendation)

Two independent reviewers reached the same verdict by different routes:
the deletion pass enumerated the surviving delta as six targeted,
individually-gateable refactors and observed that doc 02's own
"bit-identity where arithmetic is unchanged" gate *is* a refactor gate;
the clean-room's migration note reads "a refactor of ~4 files plus new
folders, not a rewrite." The deletion pass adds the sharpest point:
principle 8 (CPU always whole) is **free** under in-place migration and
a **standing hazard** under a parallel tree. **Recommendation: reverse
§15 to a staged in-place refactor with the same gates (which were
independently praised); the POC converges into the reference instead of
being deleted.** The refactor sequence: measure algebra → Frame/LocalDir
chart-locality → spreading/tilt split → Emitter extraction →
`sampleSubpath` extraction → WGSL de-quadruplication — each landing with
the full test/parity/bridge suite green.

### C. The module prune (deletion pass, upheld with amendments)

- **`measure/`** → a small file, but with the math referee's **algebra**
  (`Density<M>`, `Jacobian<From,To>` minted only by propagator code,
  `convert`, `ratio` as the sole comparison path) — not a bare brand
  ("real at rest, vacuous in motion"). Union members: `'solid-angle' |
  'area'` now; `'volume' | 'length' | 'discrete'` join with their
  occupants (union extension is free).
- **`measurement/`** → deleted. `Film` stays with its built semantics;
  accumulation is a property of the (estimator, film) pair, as the code
  and two reviewers agree. "The pixel grid is an index, not the noun"
  survives as a comment.
- **`experiment/`** → deferred. The disease (scattered bindings,
  module-scope `const propagator = euclidean`, cross-imported
  constants) is cured by honest function parameters now. The bench —
  and `assemble()`'s checks — return with the BDPT interpreter, as one
  thing. (Media's port confirmed `assemble` is the natural home for
  majorant obligations *when it exists*.)
- **`path/`** → shared types file above both executions (records +
  identity, forced by the fork protocol), not a module; the viewer
  paragraph moves out of the architecture (the viewer consumes exported
  datasets, which is precisely why it needs nothing from the
  architecture).
- **`certify.ts`** → deferred; when built (trigger: M2's
  scene-conditional winding-truncation certificate), built as the
  clean-room's **derived-never-asserted** design — coverage predicates
  on techniques, capability declarations on propagators, kernel radii
  on merge techniques, combined not asserted. That answers the
  "documentation cosplay" charge with a mechanism.
- **`WalkEvent` ghost variants** → removed from the type (the
  one-variant tag *is* the seam; TS unions extend for free). Media's
  required shapes are preserved in §4 instead — which is stronger than
  comment-ghosts, because media's port showed the real gap was never
  the variant names: it is **segment-anchored techniques** (F6) and the
  **trajectory-evaluation contract** (F3).

### D. Propagator corrections

- **B5 (math referee, unique catch): the germ lost its base point.** A
  `Tangent` with no origin determines nothing on S³; `transport` was
  underdetermined. Fix: based tangents (point + vector) or `Connection`
  carries its origin. Confirmed, breaking.
- **C2:** `spreading` specified as **|det A(ℓ)|** of the matrix Jacobi
  propagator (determinant goes negative past odd-multiplicity conjugate
  points — sin²ℓ conceals this by being a perfect square); the
  Wronskian symmetry |det A_{x→y}| = |det A_{y→x}| stated as a contract
  property (G's reciprocity silently requires it); `degenerate: boolean`
  upgraded to carrying the determinant magnitude.
- **`capability` and `transport()`** → deferred per the deletion pass
  (no consumer until M2 at the earliest; Euclidean and S³ are both
  connect-complete) — but both members' shapes stay recorded here.
- **Q5 pinned (media F3, the round's most future-saving warning):** the
  deferred propagation/traversal contract must be **trajectory
  evaluation at arbitrary parameter** — `at(germ, t) → {point, tangent,
  spreading}` plus mid-segment transport — *not* first-hit traversal.
  If M2 lands Q5 as first-hit-only, media break it and the S³ occupant
  will not notice (surfaces never ask for interior t). Composes with
  the clean-room's **chord-march contract** (propagator emits
  deviation-bounded chords; geometry intersects chords; march state is
  a declared fixed-size struct) and its **bounded-state rule** ("every
  GPU-eligible domain function declares its loop state as a fixed-size
  struct") — adopted as the M2 design input for Q5.

### E. Endpoints (BDPT F3 + media F2)

Evaluable densities (`pdfPosition`, `pdfDirection`, the sensor's
ray-direction density) are required by BDPT and were absent with no
named seam — a stopping-rule violation in the section titled "the
symmetric pair." **Named seam recorded now, with its member list, and
with media's generalization built in:** position pdf branded per
endpoint kind (`'area' | 'volume'`), frame optional (volumetric
emitters have no normal), direction domain categorical
(hemisphere/sphere). Implemented at BDPT (surface members) and media
(volume members).

### F. TransportMode: dormancy is not a valid state (deletion pass, upheld)

The light tracer *is* the second transport mode, running today, its
correctness resting on a scene accident (the dielectric's η²
telescoping outside the closed sphere). A threaded-but-unread parameter
fails the project's honesty standard. **Verdict: the parameter lands
with its one real branch implemented (importance-mode transmission
carries the η² factor per Veach's refraction asymmetry) plus a unit
test on the factor, in the same change.** Phase functions are symmetric
and ignore it (media port confirmed harmless).

### G. Amendments owed to doc 00 (documented revisions, per house rules)

1. §6b: "iff" → "if"; divergence claim conditioned on lossless
   recirculation of positive measure (math C4).
2. §1's factor table: transmittance is **not** owned by the propagator
   — the propagator owns the *geometric* segment factors (spreading,
   trajectory, visibility); transmittance is a media-layer functional
   of a propagator-supplied trajectory, re-factorized by null
   scattering into an analytic majorant segment factor × per-null-vertex
   local factors (media F4).
3. §4: the canonical measure on a media stratum is a **mixed product**
   (area at surface vertices × volume at medium vertices); the stratum
   signature carries each vertex's measure kind alongside its delta
   content (media F11).
4. Germ-identity hypotheses stated: C^{1,1} metric regularity, germ ∈
   dom(exp) — Kerr is geodesically incomplete, so this is not pedantry
   (math C1).
5. §7's quarantine gains its hypothesis: full-support BSDF sampling
   ("the walk covers everything continuous") (math C5).
6. The shared-prefix cancellation lemma stated with hypotheses, and
   named as *invalidated by BDPT* (math B3).
7. New correctness trap recorded: **roulette survival probabilities do
   not cancel across BDPT strategies of different walk lengths** and
   must be folded into per-vertex forward densities; records must carry
   them (BDPT F4 — mentioned nowhere in the prior trail).

### H. Adopted from the clean-room (novel, no counterpart in doc 02)

- The **chord-march / bounded-state** contract (→ §D, Q5 design input).
- **Derived certificates** (→ §C, the certify design when built).
- The **subpath-region axis extension** (`axis = subpath·REGION + …`) —
  independently solves BDPT F7 (two sample keys vs design/09's
  endpoint aliasing) with nothing renumbering; recorded as the BDPT-era
  sampling design, constants reserved so nothing forecloses it. Media
  F9's two addressing constraints recorded beside it: injectivity under
  unbounded per-segment families; indexed decision families in
  `SampleStream` (`stream.nullFlight(k)`).
- `Pdf` as a tagged union with a `kernel(radius)` variant (VCM's
  density estimates carried honestly) — filed for the VCM era.
- `sampleConnection` with a pmf (stochastic branch selection as the
  enumeration alternative) — filed for M2.

## 4. The constraints ledger — binding design inputs for the deferred interfaces

When the technique/strategy interface is built (trigger: BDPT), it MUST:
have path-domain densities in per-vertex canonical measure (area |
volume), per-lane (Spectral4) once any chromatic medium exists, with
the shared-prefix lemma available only as a stated optimization; use
kind-discriminated attempt inputs (at-vertex | at-segment | join with
two materialized subpath views); return tagged zeros (`offStratum` ≠
`unfound`); expose walk survival probabilities per vertex; state
reverse densities as a post-pass over materialized walks (not
streaming); accommodate multi-walk estimator descriptions (families
list, per-walk policies); key accumulation semantics and normalization
per strategy→film edge. When Q5 is designed (trigger: M2): trajectory
evaluation at arbitrary t with spreading and transport; chord-march
traversal; bounded-state structs. When media land: `media/` module
owning σ fields and phase functions; frame contract relaxed to "z = the
event kind's distinguished axis"; boundary crossings are non-vertices
consuming no randomness; medium topology state rides the hot record;
one shared majorant across hero lanes; design/04's trigger list gains
"first chromatic medium"; `contribution` becomes majorant-parameterized
in extended space. These are review findings, not guesses — deferral
loses nothing while this ledger survives.

**Ledger amendments from round 2 (2026-07-20, `04-review-round-2.md`)** —
seven entries added, one restoring a dropped residual:

- **Q5's derivative surface** (restores doc 00 §6a's residual, which
  this ledger dropped — the exact silent-omission pattern Q5's pinning
  exists to prevent): at the manifold-methods trigger, the propagator
  exposes the **matrix Jacobi propagator** A(t) — d(exp) and its
  t-derivative — with honest degeneration at conjugate points; scalar
  `spreading` = |det A| stays. Also from round 2 (math C4): the M2
  contract owes BVP *conditioning* reporting on connect (germ error ∝
  1/sin d near antipodes — value-honesty about spreading does not
  report it) and defined behavior at exact zero in f32.
- **Estimated densities**: the technique density member admits an
  `estimated` variant (unbiased contribution weights, ReSTIR/GRIS —
  doc 00's "resampled" certificate species), beside the `kernel(radius)`
  variant filed for VCM. Exact evaluability is the default, not the
  ceiling.
- **The walk's direction-sampler seam** (binds `sampleSubpath`'s future
  signature): at guiding, a sampler parameter (VertexCtx-with-Point →
  {wiLocal, mixture pdf}, default = `Material.sample`) whose mixture
  pdf **is** the walk density downstream; full support required per the
  quarantine's amended hypotheses.
- **Spatial-cache charts**: adaptive caches key on a
  propagator-exported coordinate chart (identity in Euclidean);
  directional caches interpret through the recorded `transport` member.
- **Chain families**: a PSSMLT chain family reads base axes 0/1 as
  **absolute film position** (the design/09 endpoint-aliasing
  precedent), with `SampleKey.pixelX/pixelY` as chain-slot indices —
  the pixel-in-the-key vs image-space-mutation conflict resolved the
  way the light family already resolved it. Mutated overrides quantize
  to the generator's 24-bit grid if a chain ever runs on the twin.
- **Chain-appending attempts**: strategy attempts may return interior
  vertex chains (manifold NEE) with per-found-solution densities under
  deterministic-solver membership (the germ-membership pattern
  generalized from `connect` to a constraint solver) and a solver trail
  on the record; the `'manifold'` record kind already anticipates it.
- **Derived path identity**: at reuse/chain occupants, `PathIdentity`
  becomes a union — `generated {family, key, auxVersion}` |
  `derived {base identity, transformation id}` — with the transcript as
  the practical replay handle.

## 5. Owner calls

1. **Rebuild → staged in-place refactor** (two independent reviewer
   votes; my recommendation: accept the reversal).
2. **The §3A synthesis** for the estimator layer (walk + inline
   strategies now; interface at BDPT under the ledger) — accept, or
   direct that the interface be built now to the ledger's shape.
3. **TransportMode implemented-with-test now** (vs deleted until
   rough transmission) — recommendation: implement; the occupant runs
   today.

## 6. Next

Round 2: revise doc 02 per this adjudication (after the owner calls),
amend doc 00 per §3G, then one more adversarial round per the stopping
rule — narrower charges this time (verify the revisions, not rediscover
the field). The prediction discipline held: the clean-room experiment
produced its most valuable result by *refuting* part of its prediction.
