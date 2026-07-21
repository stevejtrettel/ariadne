# 02 — Component architecture: the final recommendation

**Status:** Proposed, final consolidated revision (2026-07-20) —
supersedes revisions 1–2 and is **self-contained**: the constraints
ledger and every adjudicated decision from the review rounds are
absorbed here, so this document plus `00-s3-pressure-test.md` and
`01-critique-record.md` are the complete reading set. The raw review
records are archived under `reviews/` (deletable; their operative
content lives in §15). Awaiting the owner's read; the stopping rule is
§17. **Amended 2026-07-20 under the owner's zero-inheritance
directive: §2 (the tree) and §16 (the in-place refactor plan) are
superseded by `04-rewrite-plan.md`; the interface layer of this
document stands.**

**Provenance, one paragraph.** This proposal was hardened by seven
fresh-context adversarial reviews across two rounds: a clean-room
redesign with a registered prediction (refuted in the informative
direction — it independently derived the technique/estimator layer,
proving the tower's middle is forced by the problem); paper-ports of
BDPT, participating media, PSSMLT, path guiding, manifold NEE, and
ReSTIR against these exact interfaces; a deletion pass charged solely
with removing unearned abstractions; and two mathematical referees who
verified the S³ formulas and the Wronskian symmetry claim by direct
computation. Across all seven: **zero findings of wrong mathematics**;
every interface below either survived the ports unchanged or was
reshaped by an adjudicated finding; everything deferred is bound by the
ledger of §15, which is made of review findings, not guesses.

Interface sketches are TypeScript, concrete enough to falsify. What
this document preserves, it preserves because a theorem, a measurement,
or a stated identity commitment demands it — never because it is
already written; milestone 1 was proof of concept and all of it is
negotiable.

---

## 0. The vision, in plain language

Ariadne computes one thing: integrals over the space of light paths.
A pixel's value is I_j = ∫ f_j dμ — an integral over every path light
could take from an emitter to the sensor, whose integrand is a product
of local factors: emission where the path starts, scattering at every
bounce, geometric coupling along every segment, and the sensor's own
response W_j where the path ends. The camera does not stand outside
the integral looking at the answer — **it is the last factor inside
it**, and the pixel index j appears in that factor and nowhere else.
That one fact is load-bearing: it is why a single light path can
contribute to many pixels, why "the image" is a family of integrals
over one shared path space, and why sensors and emitters are symmetric
citizens of the same module. All of rendering lives inside that
sentence, and the codebase is organized so that you can *see* it
there: every module is a piece of the mathematical writeup, in the
same order a mathematician would present it. The domain of the integral (path space) is presented jointly by the
geometry (where events can happen) and the **propagator** (how light
moves between events). The integrand factorizes into vertex factors —
emission, scattering, sensor response, each a purely local operation in
a tangent space — and segment factors, owned by the propagator. Ways of
*sampling* paths are **techniques**; combinations of techniques with
weights are **estimators**; and the whole system of random choices is a
pure function of explicit sample coordinates, so any path ever traced
can be reconstructed, inspected, and replayed exactly.

Three commitments make Ariadne itself rather than another renderer.

**First: straight lines are a special case.** Most renderers weld "how
light travels" into every corner of the code. Here it is one component
— the propagator — with an interface honest enough that spherical
space, hyperbolic space, or the neighborhood of a black hole plug in
where Euclidean space plugs in today. This forces unusual honesty
everywhere: two points may be joined by zero, one, or many light
trajectories, so a "connection" is a set; distance-squared falloff is
one instance of a curvature-dependent spreading factor; and the
scattering code never touches world coordinates at all, so it cannot
even express an assumption that space is flat.

**Second: correctness is structural, not aspirational.** Every sampled
quantity carries its probability density, every density carries the
measure it lives in, and perfectly sharp (delta) events are marked
categorically rather than given fictional densities — so the
ingredients of every correctness argument are preserved by
construction, never reconstructed by heroics. When a technique cannot
produce a path, it says zero, honestly, and the estimator remains
unbiased with more noise rather than silently wrong. Where bias is
accepted deliberately (a depth cap, a truncated enumeration), it is
labeled with the exact limit in which it vanishes. The goal is that
"is this image correct, and if not, why not, and by how much" is
always an answerable question.

**Third: the renderer explains itself.** There are two complete
implementations at all times: a readable, deliberately naive f64 CPU
renderer — the executable definition of the mathematics, fully
functional at every stage of every plan — and a fast f32 GPU wavefront
renderer built from measured decisions. They are twins: given the same
seeds they trace the *same paths*, compared per-decision, and when they
disagree an instrument (the path microscope) names the exact quantity
that forked. Correctness is checked three independent ways — the twins
agree path-by-path, different estimators of the same integral converge
to the same image, and hand-derived witness values pin the physics —
because each net catches what the others cannot.

The growth model follows from the mathematics: the theory of light
transport is one integral with many sampling schemes, so every future
algorithm — bidirectional tracing, photon merging, Metropolis, path
guiding, participating media — arrives as *new techniques and new
weights over the same walk, the same densities, and the same
propagator*, not as a new renderer bolted alongside. The discipline
that keeps this honest: mathematical vocabulary is made general on day
one (that part is cheap and load-bearing), while machinery — compilers,
frameworks, interpreters — waits until a concrete algorithm demands it,
with its future shape already pinned by the ledger in §15 so that
waiting costs nothing. What exists at any moment is small, legible,
and provably correct; what will exist has a named seam and a stated
trigger; and nothing in between.

---

## 1. Design principles

1. **The code mirrors the tower** (00 §1): a file's location answers
   "where does this appear in the mathematical writeup?"
2. **Invariants absolute, representations lazy.**
3. **Chart-local interfaces where the math is chart-local.** Vertex
   factors never see ambient coordinates — the factorization theorem
   enforced, and why S³ leaves them untouched (00 §5).
4. **Ambient space is opaque above the propagator.** `Point` and
   `Tangent` are propagator-exported types; no arithmetic on them
   outside `propagator/` and `geometry/`. Enforced mechanically (§13).
5. **Policies are data, bindings are parameters.** Termination, seeds,
   heuristic choices, majorants (later): fields and arguments — never
   module constants, never module-scope occupant bindings.
6. **No frameworks.** Values and pure functions; no class hierarchies;
   the only interpreter (a data-driven estimator executor) is deferred
   with its trigger (§14).
7. **The second-occupant rule governs the refactor itself.** No
   interface is settled until both existing occupants (PT and LT) run
   on it.
8. **The CPU renderer is always whole.** At every stage boundary the
   reference execution renders every scene with every estimator the
   project has. Under in-place staging this holds by construction.
9. **The bounded-state rule:** every GPU-eligible domain function is
   expressible without recursion, with any iteration bounded and its
   loop state declared as a fixed-size struct (so the engine can park
   it in a record across kernel passes); set-valued results are exposed
   as enumeration, never materialized arrays. This is what lets curved
   propagators exist in WGSL at all; it binds every interface below.

## 2. The tree (pruned to present occupants) — SUPERSEDED

> **Superseded 2026-07-20 by `04-rewrite-plan.md` §2** (owner's
> zero-inheritance directive; this section's tree was adjudicated
> partly on incumbency and concealed the scene's missing home). Kept
> for the record; do not build from it.

```
src/
  measure/         the density algebra — deliberately tiny (§3)
  spectral/        the λ coordinate and color pipeline        [as today]
  sampling/        primary sample space: axes, providers, streams, maps  [+ maps.ts]
  geometry/        shapes, intersection, surface frames (§5)
  propagator/      Point/Tangent, based germs, connect, spreading (§4)
  materials/       chart-local scattering; TransportMode implemented (§6)
  endpoints/       symmetric Emitter/Sensor; density seam named (§7)
  path-record.ts   shared record/identity types above both executions (§8)
  estimator/       the walk, MIS, Contribution, and the two named
                   estimators as thin compositions (§9)
  reference/       f64 execution: drivers, scene, film, observers,
                   fork protocol (§12)
  engine/          f32 wavefront execution; kernels assemble
                   estimator WGSL (§12)
  probes/          measurement instruments                    [as today]
  reference-app/   the observability surface                  [as today]
```

Import DAG, strictly downward; `reference/` and `engine/` never import
each other; nothing above `propagator/` imports an occupant by name.
Domain modules that compute carry `.wgsl` twins under the parity
harness, as today.

Deliberately *absent* — adjudicated against, each with its trigger in
§14: a `measurement/` channels module (accumulation is a property of
the estimator×film pair, not of a channel), an `experiment/` bench
(honest parameters cure the disease today), a uniform
`ConnectionStrategy`/`EstimatorDescription` layer (LT has one strategy
and no MIS — a uniform interface would be settled against nothing),
`certify.ts` (returns as *derived* certificates with a real consumer),
and a `path/` module (a shared types file suffices).

## 3. `measure/` — the algebra, not a bare brand

A phantom brand polices assignment but goes dark in arithmetic — "real
at rest, vacuous in motion." The module is therefore a *closed
operation set*, small enough to read in one sitting, and the only place
measure conversions exist:

```ts
export type Measure = 'solid-angle' | 'area';
  // 'volume', 'length', 'discrete' join with their occupants (media,
  // multi-emitter); union extension is free. The canonical measure on a
  // path stratum is the per-vertex canonical product (00 §4).

export type Density<M extends Measure> = number & { readonly __m: M };

/** Minted ONLY by propagator/geometry code — the Jacobian carries its
 * conversion direction in the type. */
export type Jacobian<From extends Measure, To extends Measure> =
  number & { readonly __from: From; readonly __to: To };

export function convert<F extends Measure, T extends Measure>(
  d: Density<F>, j: Jacobian<F, T>): Density<T>;

/** The sole SANCTIONED comparison path: ratios of same-measure
 * densities (MIS weights consume these). */
export function ratio<M extends Measure>(a: Density<M>, b: Density<M>): number;
```

**Value convention:** a `Jacobian<F,T>` is the number J satisfying
`Density<T> = Density<F> · J` — the Radon–Nikodym derivative dF/dT
along the minting germ. The solid-angle-direction mint is
spreading/|cosθ|, the area-direction mint |cosθ|/spreading; the type
carries the direction, this sentence carries the meaning. (The brand
cannot carry the *germ*: a Jacobian minted for one germ type-checks
against a density from another — a comment-level obligation at mint
sites.)

**Enforcement honesty:** a TypeScript intersection brand is a subtype
of `number`, so raw arithmetic on branded values silently strips the
brand and compiles. The brand alone polices assignment, not motion.
Closure is delivered by §13's *type-aware* lint rule — arithmetic
operators on `Density`/`Jacobian`-typed operands are banned outside
`measure/` and the estimator layer's declared throughput-fold sites
(the fold β·f·cosθ/pdf is the one sanctioned untyped operation, named
here rather than smuggled).

**Carrier note:** the `Measure` union extends for free; the *carrier*
does not. Chromatic media make densities per-lane (Spectral4-valued),
which changes the carrier of `Density`, `convert`, and `ratio` — a
signature migration, recorded in the ledger (§15), not a union
extension.

**Whole-path products deliberately have no type**: the canonical path
measure has a runtime exponent no phantom type can carry. Claims about
path-level densities are made per-vertex and folded by the estimator
layer; full-path measure typing is a ledger question for BDPT.

**Amended 2026-07-20 (owner adjudication, rewrite walkthrough): the
module grows from density algebra to measure vocabulary — the
`DecomposedMeasure` object.** One generic object, instantiated
everywhere a random decision is drawn: a measure on a space X with
reference measure m, presented as finitely many **atoms** + finitely
many **curves** with arclength densities + an **absolutely
continuous** part via its density against m (carrier hypothesis:
nothing wilder — fractal supports excluded); `sample` draws from the
whole and marks its component (the letter of the stratum word);
evaluation is per-component. The instance census that earns it:
material scattering (X = directions, m = solid angle), emitter/sensor
position (m = area | length | discrete — the letter IS the measure
kind), emitter/sensor direction, wavelength selection (m = nm — the
stage-1 `SpectralDistribution` is the AC-only instance), light
selection (pure atoms), and later medium free-flight — where the
survive-to-the-surface probability is an honest **atom at t_surface**
mixed with the AC collision density, dissolving a classic special
case. The verify tier gains one **generic referee harness** over any
instance. **Stated limit (the doc-01 lesson): this object unifies
description and testing; it composes no certificates** — estimator
correctness remains a per-estimator proof obligation. Lands in code
at the top of stage 2 with its first instances.

## 4. `propagator/` — the defining seam

```ts
export type Point = ...;      // opaque above this module
export type Tangent = ...;    // BASED: carries its base point — an
                              // unbased unit 4-vector determines no
                              // geodesic on S³; free vectors are a
                              // Euclidean accident

/** A germ determines its trajectory under the stated hypotheses
 * (00 §3): C¹·¹ metric, germ ∈ dom(exp), a declared parameterization
 * normalization. */
export interface Germ {
  readonly origin: Point;        // convenience projection: the based
  readonly direction: Tangent;   // tangent is definitional; coherence
  readonly length: number;       // (direction based at origin) is a
}                                // constructor obligation. length =
                                 // parameter length under the declared
                                 // normalization.

export interface Connection {
  readonly germ: Germ;
  readonly arrival: Tangent;     // based at the target
  /** |det A(ℓ)| of the matrix Jacobi propagator (A″ + R A = 0, A(0)=0,
   * A′(0)=I): Euclidean ℓ², S³ sin²ℓ. A scalar — so the tilt/spreading
   * factorization survives anisotropic curvature (00 §2). Contract
   * properties: symmetry |det A_{x→y}| = |det A_{y→x}| (a Wronskian
   * identity; G's reciprocity requires it), and near-zero values
   * reported honestly rather than clamped silently. */
  readonly spreading: number;
}

export interface Propagator {
  /** Deterministic, finite, replay-stable; empty is a valid answer.
   * The area↔solid-angle Jacobian is minted here per connection —
   * |cosθ| is the surface's (caller-supplied), spreading is this
   * propagator's. */
  connect(a: Point, b: Point): readonly Connection[];
  /** Amended 2026-07-20 (owner adjudication in the rewrite
   * walkthrough; supersedes `offsetOrigin(position, normal)`, which
   * fused two owners): the propagator owns only the MECHANICS of
   * moving a point off a surface in this space; the CLEARANCE is the
   * intersector's own error bound, carried on the hit (geometry, §5)
   * and composed at the single spawn site. Rationale: the offset
   * magnitude is a fact about geometry's arithmetic, not about the
   * space — a bound derived from data must be owned by the code path
   * that moves the data (the predecessor's stale-majorant rule).
   * pbrt-v4's pError/OffsetRayOrigin is the flat-space precedent.
   * The ErrorBound currency (ulp-of-position vs absolute regimes —
   * W-B mixes both) is designed in the stage-2 design doc; the
   * verified W-B arithmetic redistributes, not changes. */
  displace(p: Point, along: Tangent, clearance: ErrorBound): Point;
}
```

Everything else the propagator will owe is deferred to its trigger with
its shape pinned in the ledger (§15): the Q5 trajectory-evaluation
contract, capability declaration, parallel transport, the derivative
surface for manifold methods, conditioning reports, enumeration
policies, stochastic branch selection, wavelength transforms, and the
coordinate chart for spatial caches.

## 5. `geometry/` and the chart boundary

Geometry owns shapes, intersection, and the **surface frame** at a hit:

```ts
export interface Frame {
  toLocal(t: Tangent): LocalDir;   // LocalDir: unit vec3, z = normal
  toAmbient(d: LocalDir): Tangent;
}
```

Constructed once per vertex (the POC rebuilt a basis inside every
material call); the *only* ambient↔local crossing point. At media time
the contract relaxes to "z = the event kind's distinguished axis" with
a frame-from-direction constructor (§15) — foreclosing nothing now.

**Amended 2026-07-20 (owner adjudication, with §4's displace):
whoever computes a position owns its uncertainty.** Every intersector
reports its honest position-error bound on the hit it returns
(`Hit.positionError: ErrorBound`); the W-B ±256-ulp knowledge lives
here, as the analytic intersectors' declared bound, not in any
propagator. A swapped intersector (meshes) brings its own bound and
touches no other module.

**Amended 2026-07-20 (owner adjudications, rewrite walkthrough):**
(1) **Shapes are per-space occupants** — a sphere in S³ is a
different formula than in ℝ³; geometry's intersectors are authored
against a space, like scenes. The honest cost of the founding bet,
stated: adding a geometry to the space menu means writing
intersectors for it, not only a propagator. (2) **The hit carries
the orientation facts** — which side was struck and, at media time,
the three named region fields (from / to / owner — the predecessor's
war-story form; a single "material at hit" field cannot state the
fix). Geometry states these facts once; consumers apply policy and
never re-derive them. The POC's "materials own sidedness" drift is
not inherited. Shape argued in the stage-2 design doc; a cleaner
form than the three-field system may be proposed there, but must
meet the same war-story constraint.

## 6. `materials/` — chart-local scattering; the adjoint is live

```ts
export type TransportMode = 'radiance' | 'importance';

export interface Material {
  readonly delta: boolean;                     // categorical (kept as-is)
  sample(wo: LocalDir, λ: SpectralSample, u: BsdfAxes,
         mode: TransportMode): BsdfSample | null;
  evaluate(wo: LocalDir, wi: LocalDir, λ: SpectralSample,
           mode: TransportMode):
    { f: Spectral4; pdf: Density<'solid-angle'> } | null;  // null ⇔ delta
  // Named seam: reverse pdfs join `evaluate`'s result at BDPT —
  // recoverability holds the invariant until then.
}
```

**Amended 2026-07-20 (owner adjudication, rewrite walkthrough): the
contract is specified as the Lebesgue decomposition of the per-event
scattering measure, trichotomy-complete.** The material exposes the
three parts of its measure on outgoing directions: `atoms(wo, λ)` —
the purely-atomic singular part, enumerable and finite (mirror: one;
dielectric: two, Fresnel-weighted); `curves(wo, λ)` — finitely many
smooth curves with arclength densities (the ideal-fiber cone is the
named first occupant; empty for every present material); and
`density(wo, wi, λ, mode)` — the Radon–Nikodym derivative of the
absolutely continuous part, null ⇔ that part is the zero measure.
`sample` draws from the full measure and marks its component — the
**letter** from which the path's stratum-signature **word** is
spelled (per-event decompositions, composed through the walk's flow
pushforward, generate the stratification of path space; the letters
are {smooth, curve, atom} with {2, 1, 0} free dimensions).
**Carrier hypothesis, stated**: the singular part is carried by
finitely many atoms plus finitely many smooth curves — fractal
supports excluded as unphysical. Two derivations replace conventions:
the material-level delta flag becomes the computed fact
"density ≡ null," and sampling for purely-singular materials is
derived (draw a component by its weights). Owner's expectation on
record: almost every real material carries only smooth + atoms; the
curve part is implemented because the mathematics is being
implemented. The GPU boundary stands: WGSL twins compile the same
mathematics as branches and never see an enumerable interface
(bounded-state rule). Curve-technique machinery is ledger-pinned
(§15, "at the first curve-supported occupant").

**TransportMode is implemented, not dormant**: the light tracer *is*
the second transport mode, running today, correct only by a scene
accident (the η² telescoping outside the closed glass sphere). The
parameter lands together with its one real branch — importance-mode
transmission carries the η² factor per Veach's refraction asymmetry —
and a unit test pinning the factor. The stage-3 design doc must state
the convention explicitly (baseline f_s, which factor, attached to
which mode — pbrt and Mitsuba attach it to opposite-named modes because
their baselines differ); the test asserts a formula, not a sign guess.
Phase functions (media-era) are symmetric and ignore the parameter.
The delta union keeps its shape and its microscope comparands (the
observation vocabulary is part of the twin contract — adjudicated).

## 7. `endpoints/` — the symmetric pair

Sampling-side interfaces as built and derived (design/09):
`Emitter.samplePosition/sampleDirection/emitted`, extracted from the
POC's two inlined copies; `Sensor.sampleRay/connect` with per-germ
`SensorConnection[]` (the S³ ghost image falls out of the loop). The
**density seam is named, with its member list**:

> At BDPT, `Emitter` gains `pdfPosition(p)` and
> `pdfDirection(frame, wi)`, and `Sensor` gains its ray-direction
> density — position densities branded per endpoint kind (`'area'` now,
> `'volume'` for volumetric emitters), frames optional (a flame has no
> normal), direction domains categorical (hemisphere/sphere).

Delta-ness stays categorical on endpoints exactly as on materials.
Multi-emitter selection: `LightSelect` axis reserved, machinery waits
for the second light.

**Amended 2026-07-20 (owner adjudications, rewrite walkthrough):**

- **The decomposition contract instantiates twice per endpoint** —
  position and direction are each a `DecomposedMeasure` (§3): point
  light = position atom, idealized line/tube light = curve, area
  light = smooth; laser = direction atom. Endpoint letters are the
  first and last letters of the path's stratum word; the §7 density
  seam's position brands range over the letter's measure kind.
- **The universal emitter face is the direction-view at p**: every
  emitter presents its decomposed measure on the directions at a
  receiving point — *derived* for position-carried emitters (surface
  emission pushed through connect; the spreading Jacobian is the
  measure conversion), *native* for environment lights, which have no
  positional carrier at all. Solid angle at p is the common measure
  where NEE compares emitters. Per-space beneath it: the sky's
  carrier chart and the **parallax law** (Euclidean: invariant "at
  infinity"; H³: the ideal boundary; S³: no infinity exists — a
  native directional emitter must state how its view varies with p).
  BDPT's light-subpath *start* from a natively-directional emitter is
  the known awkward corner — ledgered (§15), not solved (pbrt's
  virtual disk is a Euclidean hack, not the general form).
- **The emitter capability ladder** (the propagator ladder's §7
  sibling; each rung unbiased, higher rungs cost variance off):
  1. *evaluable* — L_e at a hit; only the emissive-hit strategy
     covers it (an emissive SDF natively); NEE **honestly abstains**
     (zero, quarantine clause — variance, never bias);
  2. *position-sampleable* — NEE lights up (meshes: by-area);
  3. *direction-view-sampleable* — solid-angle NEE at p.
  Proxy sampling with unevaluable true density is the labeled
  **estimated-density** fallback (unbiased contribution weights —
  the ReSTIR/SMS certificate species), never the default. The honest
  exception stands as in doc 00 §7: a stratum reachable only through
  an abstaining strategy is named bias, reported by the coverage
  clause.

## 8. `path-record.ts` — shared types, not a module

The record vocabulary of design/07's amendment, promoted to a shared
types file above both executions (forced by the fork protocol):
`PathIdentity` (family + SampleKey + auxiliary-state version),
`PathRecord` (endpoint header, vertex records **including per-vertex
roulette survival probabilities** — see the BDPT trap in §15 — and
kind-tagged connection records with failed connections included), and
**germ data on every segment record** (00 §4: endpoints do not
determine segments; the germ is definitional in path space, and its
*record* is a cache recomputable from identity through deterministic
connect). Derived views live with their consumers. The path viewer
(three.js, drawing recorded paths into the scene) remains a downstream
consumer of exported datasets and appears in no interface.

## 9. `estimator/` — the earned middle of the tower

What lands now is exactly what two present occupants exercise; the
uniform technique interface is deferred to BDPT bound by §15 — the
review synthesis in one line: *the clean-room proved the layer is
forced, the ports dictated its future shape, the deletion pass timed
it.*

```ts
/** The walk's event — a one-variant tagged union. The tag IS the seam:
 * TS unions extend for free; media's required shapes (segment-anchored
 * strategies, the EventCtx generalization) are bound in §15 rather
 * than encoded as ghost variants. */
export type WalkEvent =
  { kind: 'surface'; point: Point; frame: Frame; woLocal: LocalDir;
    material: Material; emitter: Emitter | null };

/** The MIS state of the unidirectional pair — named, with its
 * assumptions stated: sufficient for {emissive-hit, NEE} under
 * power/balance via the SHARED-PREFIX CANCELLATION LEMMA — comparands
 * share the entire prefix and the germ, so per-vertex solid-angle
 * ratios form a valid common measure. Hypotheses: shared prefix,
 * shared germ, single light, one NEE sample per vertex, survival
 * factors identical across comparands, prevPdf meaningful against the
 * arrival germ. BDPT violates these by construction ((s,t) fans share
 * no prefix and differ in walk length), at which point densities move
 * to the per-vertex canonical-product form of §15. */
export interface MisState {
  readonly prevDelta: boolean;
  readonly prevPdf: Density<'solid-angle'>;
}

export function sampleSubpath(
  scene: Scene, propagator: Propagator,
  start: EndpointStart,             // sensor ray | sampled emission
  mode: TransportMode,
  stream: SampleStream,
  policy: WalkPolicy,               // roulette start/clamp, maxDepth — data
  visit: (ctx: VertexCtx) => void,  // observer-shaped, as today's hooks
): WalkResult;                      // materialized vertices, each with
                                    // its roulette survival probability
                                    // — BDPT's reverse-density post-pass
                                    // and join strategies consume this
```

- **`mis.ts`** — power/balance heuristics; the pairwise
  partition-of-unity as an algebra property test (w(a,b)+w(b,a) = 1);
  the replayed-path harness joins at the third strategy.
- **`contribution.ts`** — f_j evaluated cold on a `PathRecord`, stratum
  signature attached; the single-integrand identity test (incremental
  product ≡ cold evaluation) as a standing test over both estimators.
  Stated limit: in extended path space the integrand is
  majorant-parameterized — "one integrand" means one *definition*, not
  independence from estimator data.
- **`pt.ts` / `lt.ts`** — the two named estimators as thin compositions
  over the walk, connection logic **inline in the visit callback**, the
  two foreign densities computed where used, each citing the technique
  obligation (00 §1). ~100 lines each. Style rule (predecessor-
  validated): **the composition reads as the estimator's table of
  contents** — top-level control flow enumerates the estimator's terms
  by name, math in named functions, so a reviewer audits the estimator
  from the walk alone; and **one writer** — when two sites must agree
  numerically (a density sampled here, evaluated there), they call one
  function, never a "must match" comment. Each is a *pure sample →
  contribution-set function*; the film applies the contributions (this
  is what lets an MLT driver intercept the strategy→film edge with
  (a, 1−a) weighting without touching the estimator). No strategy
  objects, no description structs.
- **`estimator.wgsl`** — the twinned step and decision math the
  engine's fused kernels assemble; deletes the four-copy BSDF branch on
  the GPU side.

## 10. Film and accumulation (in the executions, not a module)

`Film` keeps its built semantics; **accumulation discipline is a
property of the (estimator, film) pair** — PT writes owned pixels, LT
splats discovered pixels. Engine realizations remain the measured
idioms (plain store; P7 fixed-point splat; sort-reduce as the named
fallback). Per-strategy normalization (design/09's A_film bookkeeping)
is declared beside the estimator that owes it; §15 carries the BDPT
requirement (per strategy→film edge). The pixel grid is an index, not
the noun.

## 11. Bindings are parameters (the bench, deferred)

The POC's disease — `const propagator = euclidean` at module scope in
both tracers, roulette constants imported from one estimator by the
other — is cured by honest signatures: propagator, policy, and seed
thread as arguments from the entry points that already exist. A plain
config record type may serve the scripts' convenience. The `Experiment`
bench, `assemble()`'s obligation checks, and `run(e, execution)` return
**with the BDPT interpreter, as one thing** — the checks earn their
keep when compositions are data rather than hand-written reviewed code;
media's majorant obligations land there too.

## 12. The executions

**`reference/`** — the f64 first attempt and always-whole renderer (principle
8): drivers, scene data, film, observers/transcripts, and the fork
protocol (unified, occupant-blind, over `path-record.ts`). Admission
test unchanged: when it disagrees with the engine, it is presumed
right; readability is load-bearing, achieved by small pure functions
composed in `estimator/`.

**`engine/`** — the f32 wavefront: kernel structure, queues, layouts,
films — all measured decisions (R1 fused, AoS 64 B, indirect dispatch,
P7 fixed-point) carried forward as evidence — with shared math
assembled from `estimator/estimator.wgsl`. Decision order remains the
twin-comparison contract (semantic axis addressing makes order a
comparison contract, not a correctness constraint). Each plan cites the
estimator it implements; the parity harness pairs them.

## 13. Cross-cutting guarantees

- **Determinism:** a reference run is a pure function of (config,
  seed); the engine film is bit-reproducible per device. Features that
  would break this must say so where their correctness is argued.
- **Replay:** every path is a pure function of (sample coordinate,
  versioned auxiliary state); a version names an **immutable snapshot**
  (training iterations bump it; snapshot retention is machine-layer),
  and is part of `PathIdentity`.
- **The DAG is lint-enforced** (dependency-cruiser/ESLint): domain
  never imports an execution; `reference/` never imports `engine/`; no
  ambient arithmetic and no occupant-by-name imports above
  `propagator/`; and the type-aware rule of §3 — arithmetic operators
  on `Density`/`Jacobian`-typed operands banned outside `measure/` and
  the declared fold sites — so measure erasure happens only through
  `convert`/`ratio` and the named fold.

## 14. What is not built (refusals with triggers)

- **Uniform technique/strategy interface + estimator descriptions** —
  trigger: BDPT; shape bound by §15.
- **The data-driven estimator interpreter, the `Experiment` bench, and
  `assemble()`** — same trigger, built as one thing.
- **Certificates** — trigger: M2's scene-conditional
  winding-truncation certificate; built as *derived-never-asserted*
  (coverage predicates on techniques, capability declarations on
  propagators, kernel radii on merge techniques — combined, not
  asserted).
- **Propagator capability/transport/Q5/derivative members** — trigger:
  M2 and the manifold milestone; shapes pinned in §15.
- **`'volume' | 'length' | 'discrete'` measures, `media/`, phase
  functions, the subpath-region axis extension, indexed decision
  families** — triggers: media and BDPT; shapes in §15.
- **Runtime technique objects on the GPU** — never; **class
  hierarchies** — never; **scene graph / parameter registry** —
  trigger: scene editing or differentiable transport; **schema/codegen
  growth, variant framework, renderer compiler** — unchanged refusals
  from design/00.
- **`Pdf`-union kernel densities** — trigger: VCM.

## 15. The constraints ledger — binding shapes for everything deferred

Extracted from the occupant paper-ports (BDPT and media in round 1;
PSSMLT, guiding, manifold NEE, ReSTIR in round 2). These are review
findings, not guesses; deferral loses nothing while this ledger
survives. Organized by trigger.

**At BDPT** (the technique interface, interpreter, and bench, built as
one thing):

- Technique densities are **path-domain**, in per-vertex canonical
  measure (area | volume), **per-lane (Spectral4-valued) once any
  chromatic medium exists** — the §3 carrier migration. The
  shared-prefix lemma survives only as a stated optimization where its
  hypotheses hold.
- Density results are **tagged**: `{density}` | `{offStratum}` (delta
  abstention — bias where sole coverage) | `{unfound}` (honest zero —
  variance) | `{estimated}` (unbiased contribution weights,
  ReSTIR/GRIS — the "resampled" certificate species; exact
  evaluability is the default, not the ceiling) | later
  `{kernel(radius)}` (VCM).
- Attempt inputs are **kind-discriminated**: at-vertex | at-segment
  (equiangular/volumetric NEE — strategies anchor on segments, not only
  vertices) | join (two materialized subpath views). Attempts may
  **append interior vertex chains** (manifold NEE) with
  per-found-solution densities under deterministic-solver membership
  (the germ-membership pattern generalized from `connect` to a
  constraint solver) and a solver trail on the record.
- **Reverse densities are a post-pass** over the materialized
  `WalkResult` (vertex i's reverse pdf needs vertex i+1 — streaming
  cannot build it). **Per-vertex forward densities fold roulette
  survival** — survival probabilities do *not* cancel across strategies
  of different walk lengths; this is a classic silent-bias source and
  the reason `PathRecord` carries survival per vertex.
- Estimator descriptions are **multi-walk** (families list, per-walk
  policies); **accumulation and normalization key per strategy→film
  edge** (one estimator writes the same film owned and contended, with
  different normalizations).
- Endpoints gain their density members (§7's blockquote).
- **Light-subpath starts from natively-directional emitters** (env
  lights): the positional-carrier-free start needs a per-space form;
  pbrt's scene-radius virtual disk is the Euclidean instance, not the
  general answer (§7 amendment).
- **Sampling**: the subpath-region axis extension
  (`axis = subpath·REGION + block`, camera = 0, light = 1; current axes
  unchanged as the degenerate case). `PathIdentity` becomes a union —
  `generated {family, key, auxVersion}` | `derived {base identity,
  transformation id}` — for chains and reuse. A PSSMLT **chain family
  reads base axes 0/1 as absolute film position** (the design/09
  endpoint-aliasing precedent; `SampleKey` pixel fields become
  chain-slot indices); mutated overrides quantize to the generator's
  24-bit grid if a chain runs on the twin.

**At Milestone 2** (the propagator contract, finalized against S³):

- **Q5 is trajectory evaluation at arbitrary parameter** —
  `at(germ, t) → {point, tangent, spreading}` plus mid-segment
  transport — *not* first-hit traversal: media evaluate σ_t at interior
  parameters, and a first-hit-only contract would break them silently
  (surfaces never ask for interior t). Realized via the **chord-march**
  contract: the propagator emits deviation-bounded chords, geometry
  intersects chords and refines against the true flow, march state is a
  bounded-state struct (principle 9).
- **Capability declaration** (`flow-only | connect-partial |
  connect-complete` — the ladder of 00 §7) and **parallel transport**
  join the interface with their first consumers.
- **The derivative surface**, at the manifold-methods trigger: the
  **matrix Jacobi propagator** A(t) — d(exp) and its t-derivative —
  with honest degeneration at conjugate points; scalar
  `spreading` = |det A| stays as-is. (This entry restores a residual
  doc 00 §6a recorded "so it cannot be discovered twice" and the
  round-1 ledger dropped — the exact silent-omission pattern Q5's
  pinning exists to prevent.)
- **Conditioning honesty**: connect reports BVP conditioning (near the
  antipode the returned germ itself carries error ∝ 1/sin d — spreading
  value-honesty does not report this) and defines exact-zero behavior
  in f32.
- The **enumeration-policy parameter** (winding bounds) with its
  scene-conditional certificate ("exact when every winding ≥ N is
  occluded"); **`sampleConnection` with a pmf** (stochastic branch
  selection as the enumeration alternative); the **wavelength-transform
  member** (wavelength-shifting propagators); the **coordinate chart**
  (`coordinates(p) → ℝⁿ`, identity in Euclidean) for spatial caches,
  with directional caches interpreted through `transport`.
- The **sn_K curvature family** with the K → 10⁻⁶ parity gate against
  the hand-written Euclidean occupant (series evaluation near K = 0),
  and the crippled-connect falsification experiment (00 §9, P2) as an
  estimator-layer acceptance criterion.

**At the first curve-supported occupant** (an ideal-fiber material or
an idealized line emitter; owner-adjudicated 2026-07-20):

- **Curve membership** for foreign-density evaluation by deterministic
  re-solve (the germ-membership pattern reused — nothing lies exactly
  on the curve in f32).
- **The curve-connection technique species**: sampling a point on a
  target cannot hit a curve-supported event (probability zero, as with
  atoms); the correct strategy samples *along the curve* and
  intersects the swept set with the target, with its density in
  arclength measure.
- The measure union gains its 1-dimensional species; canonical path
  measures gain arclength factors at curve letters; MIS stratum
  matching runs over the three-letter alphabet.

**At meshes** (owner-adjudicated 2026-07-20, rewrite walkthrough):

- **Shading normals are the documented apology, held as follows**: the
  hit carries *both* normals as facts; geometry's measure Jacobians,
  offsets, and visibility use n_g only (real area, real clearance);
  the material frame is built on n_s; the reciprocity-breaking
  asymmetry rides `TransportMode` (its second customer, after η²) with
  Veach §5.3's correction transcribed under the
  transcribe-with-deviations rule; the certificate reads "unbiased
  w.r.t. the shading-normal model," a statement about a model, not
  physics. Schüssler et al. 2017 (self-consistent microfacet
  construction) is the named candidate for an actual fix, argued in
  the meshes-era design doc. Analytic primitives are exempt: n_s ≡ n_g
  and the present census carries zero apology.

**At guiding:**

- `sampleSubpath` gains a **direction-sampler parameter**
  (VertexCtx-with-Point → {wiLocal, mixture pdf}, default =
  `Material.sample`) — a guided mixture is a closure over learned
  state, which `WalkPolicy`-as-data cannot host and chart-local
  `Material.sample` cannot see position for. The mixture pdf **is** the
  walk density everywhere downstream; full support required per the
  quarantine's hypothesis (b). Training data comes record-then-derive
  from `PathRecord`s; auxiliary-state versions are immutable snapshots.

**At media:**

- A `media/` module owning σ fields and phase functions (transmittance
  is a media-layer functional of a propagator-supplied trajectory —
  00 §1 as amended; the null-scattering re-factorization is what
  restores evaluable densities, with the majorant belonging to the
  estimator).
- The measure union gains `'volume'` and `'length'` (free); the frame
  contract relaxes to "z = the event kind's distinguished axis" with a
  frame-from-direction constructor; boundary crossings are
  **non-vertices consuming no randomness**; medium-topology state rides
  the hot record replayably; **one shared majorant across hero lanes**
  (per-lane majorants would put the lanes in different extended
  spaces); `contribution` becomes majorant-parameterized.
- design/04's trigger list gains **"first chromatic medium"** — it
  fires before dispersion does (per-lane free-flight pdfs), and nothing
  previously named it.
- Null-collision axis addressing (the flagged-open problem — confirmed
  not foreclosed): **injectivity** must survive unbounded per-segment
  families (own address bits), and `SampleStream` needs **indexed
  decision families** (`stream.nullFlight(k)`) — the named-slot API
  assumes each slot is consumed at most once per bounce.
- Predecessor war-story rules (docs/references/glsl-tracer-lessons.md
  — experience evidence, mechanisms recorded there): **a shadow ray is
  defined by its destination, not a distance** (per-segment ε-respawn
  drift silently darkened NEE through every bounded medium); **bounds
  derived from data are recomputed by the code path that moves the
  data** (a stale majorant under a live parameter → negative
  null-collision coefficients); **two-sided boundary events carry
  `region_from` / `region_to` / `region_owner` as three named fields**
  (emission keyed on the wrong one leaks light at exits, and a single
  "material at hit" field cannot state the fix); and there must be
  **one segment walker** — the predecessor's shadow walker was a
  second, divergent copy of path advance, which is how the ε-drift bug
  could exist in one and not the other.

## 16. The staged refactor (in place; the POC converges into the reference) — SUPERSEDED

> **Superseded 2026-07-20 by `04-rewrite-plan.md` §7** (owner's
> zero-inheritance directive: total rewrite staged by functionality;
> the POC becomes the frozen first attempt). The stage *gates'* evidence
> discipline survives in the new plan; the "in place" part is dead.
> Kept for the record; do not build from it.

Six stages, each landing with the full instrument suite green — 92
tests, parity suite, same-seed bridges, LT equality gate — and
**bit-identical images wherever arithmetic is genuinely unchanged**;
where a stage legitimately reorders or adds arithmetic (chart-local
frames in stage 2; the η² branch in stage 3, whose factors telescope
exactly in ℝ but not bitwise in f64), the bridge tier is the gate and
the re-baseline is documented with its mechanism (the design/08
pattern):

1. **`measure/`** algebra + `Connection` gains `spreading`/based germs
   (derived `areaToSolidAngle` kept transitionally).
2. **Chart-locality**: `Frame`/`LocalDir` through materials and
   endpoint local ops; frames constructed once per vertex.
3. **`endpoints/`**: `Emitter` extracted from the two inlined copies
   (+ `sampling/maps.ts` single-sources the polar map, CPU + WGSL);
   `TransportMode` lands with its η² branch and formula-asserting test
   — **on an atypical path** (emitter-in-glass or camera-in-medium
   configuration), because η² telescopes on enter/exit pairs and a
   typical-path test cannot see its absence (the predecessor's F-ETA
   witness is the model).
4. **`estimator/`**: `sampleSubpath` extracted; PT and LT become thin
   compositions; policies become parameters; the cross-imported
   constants die.
5. **WGSL de-quadruplication**: `estimator.wgsl` extracted; both fused
   kernels re-assembled; bridges at current tiers; GPU film
   bit-reproducibility re-verified.
6. **`path-record.ts`** promotion + the occupant-blind fork protocol
   (the audit item design/07 already named); both microscope targets
   reproduce.

No stage strands the CPU renderer (principle 8, free by construction);
no stage relitigates a measured representation decision. Each stage's
design details are argued in a design doc before its code, per house
rule.

## 17. Review status and the stopping rule

Machine review is **converged**: round 1 (five charged reviews) broke
interfaces and was adjudicated into revision 2; round 2 (two narrow
verifiers) changed zero interface sketches — its findings were theorem
clauses in doc 00 and ledger commitments, all applied. The finding
depth is strictly decreasing while reviewer effort is not; a third
fleet round would be past the knee, where reviewers hunting to justify
a charge produce plausible additions rather than falsifications.

**The remaining gate is the owner's read** of doc 00 and this document
(§3–§4 and §9's stated hypotheses deserve the hardest look; §16's gate
classification per stage the most practical one). **Stopping rule:**
commit and begin stage 1 when that read produces no finding that
changes an interface (naming, wording, and additions behind
already-named seams do not count). After commitment, the next reviews
are the occupants themselves: S³ is Milestone 2's referee, and the
crippled-connect experiment is this document's registered falsification
test.

## Boundaries

This document does not: finalize the propagator contract (M2's job),
decide media formulation or BDPT specifics beyond the ledger's binding
shapes, choose flagged names (`estimator/` vs `transport/`), or specify
WGSL layouts beyond carrying forward measured decisions. The archived
review records under `reviews/` are historical (their internal
cross-references use the old 03/04 numbering); everything operative
from them lives in this document, `00-s3-pressure-test.md` (as
amended), and `01-critique-record.md`.
