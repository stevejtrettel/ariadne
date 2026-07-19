# 00 — The transport vocabulary under S³: a pressure test

**Status:** Proposed (drafted 2026-07-19 from the architecture design
conversation; awaiting owner review). This is the gating document for
the milestone-1 architecture document: the vocabulary it proposes to fix
(measurement, technique, estimator) is tested here against the hardest
near-term occupant — the S³ propagator of Milestone 2 — entirely on
paper. If the vocabulary survives, the architecture document is founded
on it; where it bent, the bends are recorded as the finding. Grounded in
the milestone-1 paper trail (docs/overview/, docs/design/,
docs/experiments/) and the adversarial rounds recorded in
`01-critique-record.md`; sources in
`docs/references/estimator-theory.md`.

The one-sentence outcome, stated up front: the vocabulary bent twice —
**intensity replaced probability density**, and **germ identity replaced
branch labels** — and broke nowhere. Both bends made the design smaller,
not larger.

---

## 1. The vocabulary under test

The architecture-to-be organizes the renderer as a tower, each layer a
client only of those below. Stated compactly, with the amendments that
survived adversarial scrutiny built in:

- **Measurement.** A family of functionals I_j = ∫_Ω f_j dμ (pixels,
  transient bins, AOV channels). The sensor importance W_e is the _only_
  pixel-dependent factor of f_j — the rigorous scene/camera cut, and why
  one path may report to many measurements.
- **Domain.** Path space Ω, stratified by length and by delta signature.
  Its support comes from the geometry; its segments and measure
  structure come from the propagator. _Amended by this document:
  segments are trajectories, not endpoint pairs (§4)._
- **Integrand.** f_j factorizes into **vertex factors** (emission L_e,
  scattering f_s, importance W_e — all local to a tangent space) and
  **segment factors** — of which the propagator owns the *geometric*
  ones (spreading, the trajectory itself, visibility along it), while
  transmittance is a media-layer functional of a propagator-supplied
  trajectory, re-factorized by null scattering into an analytic majorant
  segment factor times per-null-vertex local factors (reviews/round-1.md §3G, amended
  2026-07-20 — the original "all owned by the propagator" was
  structurally wrong for heterogeneous media). The
  scattering/propagation module split is this factorization, not a
  taste.
- **Technique.** A point process on Ω with an **evaluable intensity
  density** per stratum, in the canonical measure, carrying a **stratum
  signature** (which factors are delta). The one-sample probability
  density is the degenerate case; intensity is what MIS weights consume
  (Campbell's formula gives unbiasedness).
- **Estimator.** A family of techniques plus a **correctness
  certificate**, by species: linear/MIS (partition of unity), resampled
  (unbiased contribution weights), chain (stationarity + normalization),
  density-estimation (consistency). Certificates name proof obligations;
  they do **not** compose automatically.
- **Realization.** Every technique is an explicit map Φ from primary
  sample space; replayable sampling is "Φ is pure." (Adaptive state —
  guiding, temporal reuse — enters Φ only as versioned input.)
- **Machine.** Records, queues, films: representations of all the above,
  owning nothing mathematical.

**Stated limits** (what the vocabulary does _not_ guarantee): variance
optimality of MIS heuristics under correlated sample families; automatic
composition of certificates; majorant-independence of extended path
space for media. These are the adverbs that fell under scrutiny; the
nouns above are what stood.

The test: instantiate the light tracer — built, measured, and understood
in Euclidean space (design/09, experiment 009) — as a technique in S³,
and see which parts of this vocabulary strain.

---

## 2. The S³ toolkit (everything is closed-form)

Unit-radius S³ ⊂ ℝ⁴ throughout; general radius returns via the
curvature family in §8.

**Points, geodesics, distance.** A point is a unit 4-vector x; a
direction is a unit ω ∈ T_xS³ (ω·x = 0). The geodesic is

    γ(t) = cos t · x + sin t · ω,     γ′(t) = −sin t · x + cos t · ω

— a great circle of period 2π. Distance d(x,y) = arccos(x·y) ∈ [0, π].
Numerics note: the chords |y−x| = 2 sin(d/2) and |y+x| = 2 cos(d/2)
give well-conditioned distance at both ends of the range; arccos does
not.

**Connect — the full enumeration.** For y ∉ {x, −x} the great circle
through x and y is unique, but the connecting _segments_ are countable.
With ω₊ = (y − (x·y)x)/sin d, the segments leave along ±ω₊ with lengths

    ℓ = d + 2πk          (orientation +, winding k ≥ 0)
    ℓ = (2π − d) + 2πk   (orientation −, winding k ≥ 0)

Two computed facts with consequences: the (−)-segment **arrives at y
from the direction opposite** the (+)-segment (γ̃′(2π−d) = −γ′(d)), and
since |sin ℓ| = sin d for every one of them, **all segments share the
same spreading magnitude** — they differ only in endpoint-tangent signs,
occlusion, and accumulated length. At y = −x the connection set is a
continuum (every direction reaches the antipode at t = π): the conjugate
point (§6a).

**Spreading — the 1/r² replacement.** The Jacobi equation J″ + J = 0
with J(0) = 0, J′(0) = 1 gives J = sin t; two transverse dimensions each
scale by sin t, so a pencil of solid angle dω at x spans transverse area

    dA⊥ = sin²(ℓ) dω

at arc length ℓ. (General-object note, added 2026-07-20 per reviews/round-1.md §3G:
the isotropic argument is constant-curvature-only; the general spreading
is **|det A(ℓ)|** of the matrix Jacobi propagator A″ + R(t)A = 0,
A(0) = 0, A′(0) = I — a scalar, so the factorization below survives
anisotropic curvature unchanged; det A itself changes sign past
odd-multiplicity conjugate points, which sin²ℓ conceals by being a
perfect square, and the symmetry |det A_{x→y}| = |det A_{y→x}| —
required silently by G's reciprocity — is a Wronskian identity the
propagator contract states as a property.) The measure conversion and per-segment coupling follow:

    p_A = p_ω · |cos θ_y| / sin²(ℓ)
    G = |cos θ_x| · |cos θ_y| · V / sin²(ℓ)

sin² is **non-monotonic**: falloff to ℓ = π/2, then refocusing —
brightness _increases_ with distance past the equator. The inverse-square
law is revealed as the K = 0 case of the Jacobi determinant, which is
exactly the abstraction the propagator vocabulary wanted (§8).

**Parallel transport is nearly free.** Along γ, the orthogonal
complement of the plane span(x, ω) is _constant in ℝ⁴_; only the
in-plane component rotates with the circle. Carried frames cost one 2D
rotation.

**Scene primitives.** A metric sphere is a hyperplane slice
{p : p·c = cos r} (intrinsic area 4π sin² r); the ray intersection
reduces to A cos t + B sin t = cos r with A = x·c, B = ω·c — closed
form, multiple roots per period. "Planes" are great 2-spheres
{p·c = 0}. A dimension count in ℝ⁴ shows **every great circle
intersects every great sphere**, so a "ball on a plane" scene has no
miss path at all.

**No infinity.** A ray that misses everything is _periodic_, not
escaped. "Miss," "environment light," and "directions at infinity" are
Euclidean-specific concepts. (H³ returns them via its ideal boundary —
a note for the family view of §8, not for this milestone.)

---

## 3. The general case is worse than S³ — which fixes the design

S³ is atypically kind: connections always exist, come in a clean
orientations-times-windings grid, and are closed-form. Generically none
of that survives. Connecting geodesics are the critical points of the
energy functional on paths from x to y, and as the endpoints move,
critical points are **born and annihilated in pairs at caustic
crossings** — the content of the odd-image theorem in gravitational
lensing. The branch count is not merely unknown; it is _discontinuous in
the endpoints_. Any scheme that assigns connections stable global
indices ("branch 3 of this pair") is doomed in principle.

What survives is the minimal commitment. A connection needs exactly two
things: enough data to evaluate its contribution, and a replay-stable
identity. Both are its **germ** — *base point*, departure tangent, and
length — which determines the trajectory completely under stated
hypotheses (amended 2026-07-20, reviews/round-1.md §3G): a C^{1,1} metric (below that
regularity geodesics can branch from initial data), the germ in the
domain of the exponential map (automatic on complete manifolds by
Hopf–Rinow — a Riemannian statement — and *not* automatic on Kerr,
which is geodesically incomplete; `connect` guarantees it by
construction and foreign re-evaluation must not assume it), and a
**declared parameterization normalization** — unit speed in the
Riemannian case; null geodesics (Kerr's photons) admit no arclength, so
"length" always means parameter length under the declared affine
normalization (round-2 amendment). The tangent is a *based* vector — a
unit 4-vector orthogonal to nothing in particular determines no
geodesic on S³. The (ε, k) grid above is a human-readable
name for what the germ already determines; in a Kerr metric there is no
such name and none is needed.

---

## 4. The domain amendment: trajectory-valued segments

The one change S³ forces on the domain, and it costs a sentence, not a
subsystem:

> A path is a sequence of vertices _and trajectory segments identified
> by their germs_. Endpoints do not determine segments.

The same vertex pair joined by the short arc versus the long arc is two
different physical paths — different occlusion, length, arrival
tangents, and (for a camera connection) different pixels. The canonical
measure on each stratum is the canonical *product* over vertices —
area at surface vertices, volume at medium vertices (amended
2026-07-20: "area product" was surface-only shorthand; the stratum
signature carries each vertex's measure kind alongside its delta
content) — and the discrete choice among connecting trajectories rides
along as part of the point of path space, with densities per-germ. Euclidean space is the
degenerate case where every germ set is a singleton and the
identification is invisible — which is why nothing in the existing code
notices it exists.

Record-vocabulary consequence: approximately none. Per-segment departure
direction and length are already stored (Connection, the path-record
schema); the amendment reclassifies them from _cache_ to _definition_.
The one Euclidean habit that dies: arrival direction is **not** the
negated departure direction — they live in different tangent spaces —
and the contract's separate `direction` / `arrivalDirection` fields stop
being pedantry.

---

## 5. The light tracer as a technique in S³ (the centerpiece)

**The walk is untouched in structure.** Sample y₀ on the emitter
(intrinsic area), sample a direction (cosine hemisphere in T_{y₀} — the
tangent space is Euclidean, so _every local sampling operation is
unchanged_), extend by geodesic flow to the first hit, scatter,
roulette. First-hit keeps the walk single-valued: one direction, one
trajectory, one vertex — the walk never has a multiplicity problem, in
any geometry. Its density telescopes exactly as in Euclidean space with
sin²ℓ replacing d² in each conversion:

    λ(y₀ … y_s) = p_A(y₀) · ∏ᵢ p_ω(ωᵢ) · |cos θ_{i+1}| / sin²(ℓᵢ)

(roulette survival folded in as usual).

**The connection is where the amended vocabulary earns its keep.** From
each walk vertex, `connect(v, camera)` deterministically enumerates
segments up to a policy bound; for each unoccluded germ g the technique
splats. Because every found segment is produced _with certainty_ once
the subpath exists, **the intensity of the technique at (path, g) is
just the subpath's walk density** — no branch-selection probability, no
fictional randomness, no sum over branches. Each germ is a distinct
point of path space; Campbell's formula does the rest. The stratum
signature is identical to the Euclidean light tracer's (delta camera
position), and the partition-of-unity statement is per-(path, germ) —
trivially 1 while LT is the only technique in its family, well-defined
when PT joins it.

**The camera needs no re-derivation.** The pinhole film is a chart on
the direction sphere at the camera — entirely tangent-space-local — so
the importance and film-point inverse map of design/09 are
**formula-identical**. The derived splat adapts by one substitution
(d² → sin²ℓ_g, evaluated per germ):

    splat(g) = β · f_s(v; ω_in → ω_g) · cos θ_v(g) · V(g)
                 · fl² / (A_film · sin²(ℓ_g) · cos³θ(g))

This is the factorization theorem doing real work rather than being
admired: vertex factors are chart-local, so S³ touches the propagator
and the measure conversions and _nothing else_. The north-star test
("only the propagator changes") passes at the level of mathematics.

**One delight, and a test image.** The (−)-orientation segment arrives
at the camera from the backward hemisphere: a wide-field camera images
every unoccluded vertex **twice** — the object and its antipodal ghost —
from a single connect call, two germs, two pixels. The ghost is not a
feature to implement; it falls out of looping over `Connection[]`.

---

## 6. The strains, and how each resolves

### 6a. Conjugate points are a singularity of the measure conversion

As y → −x, sin²ℓ → 0: the area↔solid-angle Jacobian degenerates, the
BVP's plane becomes ill-conditioned (∝ 1/sin d), and at the exact
antipode connect returns a continuum. Resolution: radiance along any
_fixed direction_ stays bounded, so **solid-angle-measure techniques are
fine**; only strategies that sample in area and convert (NEE-style)
inherit the 1/sin² blowup — unbounded integrand, generically finite
integrals (the singular set is measure-zero in the film integral, the
same status as Euclidean caustics), but **infinite variance near
antipodal geometry**. The vocabulary absorbs this — it is precisely what
"densities carry their measure" is for — at the price of two honest
additions: the propagator must report near-degeneracy on connect
(already its contract's spirit), and area-sampled techniques carry a
variance warning near conjugacy (the MIS story: lean on solid-angle
techniques there). **Named residual, deferred:** future manifold methods
need the derivative d(exp) itself, not just its determinant, and that
object genuinely degenerates at conjugate points in a way no measure
choice hides. That is a Milestone-3+ problem; it is recorded so it
cannot be discovered twice.

### 6b. Existence of the integral is a scene hypothesis

All windings of a connection share sin²ℓ, so in a lossless transparent
scene the winding sum diverges — and so does the Neumann series: light
in a compact lossless universe recirculates forever. Euclidean rooms are
saved by absorption and open scenes by escape; S³ has no escape. The
crisp condition (amended 2026-07-20 twice — round 1 fixed the "iff";
round 2 caught that pointwise-positive loss is not enough, by the
counterexample albedo a(x) = 1 − x² near a boundary point: every
recirculating path loses, yet ∫ dx/(1 − a(x)) diverges): **loss per
period uniformly bounded away from zero** (albedo ≤ a_max < 1, or σ
bounded below — equivalently, transport-operator spectral radius < 1)
**is sufficient for convergence, and divergence follows whenever
lossless recirculating directions occupy positive measure** — a single
lossless closed geodesic carries infinite pointwise radiance only on a
measure-zero set, which does not by itself obstruct finiteness of I_j. Loss comes from enclosure by
absorbing surfaces (any closed scene with albedo < 1: every long arc
hits a wall) or absorbing media (per-winding factor e^(−σ·2π) makes
the sum geometric).
Consequences for the vocabulary: "I_j exists" becomes a _named scene
hypothesis_, not a background assumption; and truncating the enumeration
at winding N carries a **scene-conditional certificate** — _exact_ when
every winding ≥ N is occluded (in a closed Cornell-type scene, N = 0
already qualifies), _biased_ otherwise. A certificate with a hypothesis
is a new flavor in the taxonomy, and an honest one. (Transient rendering
sidesteps the whole question by bounding path length.)

### 6c. Foreign densities need first-hit queries

Evaluating "what density would the walk have assigned to (y, g)"
requires confirming y is the first hit along g — a visibility-shaped
query per germ per MIS evaluation. Same _kind_ of cost as Euclidean MIS
(where the shadow ray already established it), multiplied by germ count.
This is representation-layer pressure, priced by the profile criterion;
it is not a vocabulary problem.

### 6d. The miss path is a policy

A periodic unoccluded ray must be terminated by policy (bounded arc
length per extend), and that policy carries a bias label under the same
scene-conditional logic as 6b. The open-sky scene of the Euclidean suite
has no S³ analogue; the reference-scene suite for Milestone 2 must be
chosen with that in mind.

---

## 7. Incompleteness is variance, not bias: the quarantine

The general-geometry fear — connections are hard to find, counts are
unknowable — resolves into the strongest structural result of this
test.

**The claim.** Let connect be a _deterministic_ solver returning some
finite found-set of germs, with no completeness guarantee. Then any MIS
estimator that (a) uses each technique's honest intensity — zero on
unfound germs — (b) includes a walk with **full-support direction
sampling** in its family, and (c) terminates that walk with **strictly
positive continuation probability at every depth** (roulette, not hard
truncation), is **unbiased**. (Hypotheses (b) and (c) amended
2026-07-20, rounds 1 and 2: a glossy material with truncated sampling
support breaks coverage in *direction*; a maxDepth cap breaks it in
*length* — deeper strata get honestly-zero walk density with no
fallback, which is §6d's policy bias, and the theorem must carry the
hypothesis rather than hide it. Coverage clauses belong to the
certificate, not to faith.)
Sketch: a path reaching the light along an unfound geodesic has NEE
intensity honestly 0, walk density positive; the MIS weights are 0 and 1
respectively; the partition of unity holds on every stratum the walk
covers, and the walk (one direction → one trajectory → one first hit)
covers everything continuous. The unfound branch is not an error — it is
a stratum where one technique abstains and the universal fallback
covers. The image is noisier exactly where the solver is blind: missing
geodesics are the curved-space analogue of fireflies, not of bias.

**What the contract must promise is determinism, not completeness.**
Foreign-density evaluation re-runs connect and tests germ membership in
the found-set; a deterministic, replay-stable solver makes intensity
evaluable. A stochastic solver (random restarts, SMS-style) drops into
the estimated-intensity regime — a labeled outer edge, not the default.

**The honest exception.** Incompleteness _does_ bias exactly where a
connection strategy is the sole coverage of a stratum: **delta
endpoints**. The light tracer reaches a pinhole only through connect;
unfound camera germs are lost light (in S³: missing ghosts), and no walk
rescues a delta endpoint. This is the same coverage clause that already
says LT cannot see the mirror sphere — the certificate machinery catching
it rather than hiding it.

**The capability ladder** (each rung costs nothing to the rungs below):

1. **Flow-only** — the propagator can integrate geodesics forward;
   connect returns the empty set. Pure BSDF-sampling path tracing works,
   unbiased. The graceful floor for any new geometry: implement the ODE,
   get a correct renderer.
2. **Partial deterministic connect** — NEE, LT, and BDPT connections
   light up, unbiased wherever the walk covers, variance where the
   solver is blind, named bias only at delta endpoints.
3. **Complete connect** — Euclidean, S³, H³ closed forms. Full
   efficiency; exact certificates.

Everything hard — shooting methods, winding searches, caustic handling —
lives inside one propagator occupant's connect, behind an interface the
estimator layer already has: _loop over `Connection[]`_. Nothing above
the propagator consumes anything but the returned array and its
determinism; the complexity cannot propagate upward.

---

## 8. Contract fallout: what Milestone 2 must finalize

1. **Split spreading from tilt.** The current `areaToSolidAngle(cosθ)`
   mixes two owners: the spreading (the Jacobi determinant — the
   propagator's) and the cosine (the landed-on surface's — the
   integrand layer's). S³ forces the split: the propagator returns
   spreading(ℓ) and endpoint tangents per connection; G is assembled
   above it. This is the pressure test finding a real interface break on
   paper, before code calcified around it.
2. **Connect returns a deterministic finite set of trajectories** —
   germ (departure tangent, length), arrival tangent, spreading, and a
   degeneracy report — under a declared capability level (the ladder of
   §7) and a declared enumeration policy (winding bound), whose
   certificate is scene-conditional (§6b).
3. **The curvature family is one propagator.** With
   sn_K(t) = sin(√K t)/√K (→ t as K → 0, → sinh(√−K t)/√−K for K < 0),
   spreading is sn_K², and S³/E³/H³ are one occupant with a parameter.
   This hands the twin discipline a gift: **the K → 10⁻⁶ propagator must
   agree with the existing hand-written Euclidean occupant** — a
   cross-validation no pair of independently written occupants would
   provide. (Numerics: sn_K needs series evaluation near K = 0.)
4. **Numerical robustness flags** for the experiment docs, not solved
   here: distance via chords (§2), plane construction conditioning near
   antipodes, unit-vector renormalization drift in f32, sn_K near K = 0.

---

## 9. Verdict, registered predictions, acceptance criteria

**Verdict.** The vocabulary survived. Its two bends — intensity for
probability density, germ identity for branch labels — were both
discovered by this test and both made the design smaller. The strains
(conjugacy, existence, completeness) each resolved into a named
hypothesis or an honest certificate rather than a new subsystem. The
architecture document can be founded on the §1 tower as amended.

**Registered predictions** (written before Milestone 2 runs, per the
experiment discipline):

- **P1 (camera untouched).** Running the S³ light tracer requires no
  change to `endpoints/` beyond consuming per-germ arrival tangents; the
  design/09 splat constant appears with only d² → sin²ℓ.
- **P2 (the quarantine, falsifiably).** Crippling S³ connect to the
  primary germ only leaves the PT image in agreement with the reference
  within noise (unbiased), while the LT image loses exactly the
  (−)-orientation ghost energy. If P2 fails, §7 is wrong and the
  architecture doc's estimator section must be rewritten.
- **P3 (the K-family gate).** The constant-curvature propagator at
  K = 10⁻⁶ passes the existing Euclidean parity suite at its current
  tolerance tiers.
- **P4 (conjugacy variance).** Near-antipodal emitter placement shows
  area-sampled NEE variance growing ∝ 1/sin⁴(d) while BSDF-sampled
  estimates remain bounded — the §6a mechanism made visible.

**Acceptance criteria for Milestone 2** therefore include estimator-layer
tests, not only the propagator contract: the per-germ intensity
evaluation, the partition-of-unity assert on replayed S³ paths, and the
P2 crippling experiment.

## Boundaries

This document does not: write the architecture document (it gates it);
decide participating-media formulation (the majorant-dependence of
extended path space is a named open commitment); choose S³ scene formats
or primitive sets beyond noting the closed forms exist; treat H³ beyond
the family parameterization; or touch machinery (schema systems,
compilers) in any way. The light tracer was chosen as the test
instrument because it is the most recently built, most completely
measured occupant; BDPT in S³ — where found-set membership enters MIS
weights across two subpath families — is the architecture document's
stress test, not this document's.
