# 01 — The critique record: how the vocabulary was hardened

**Status:** Record (2026-07-19). Two adversarial rounds preceded and
produced the vocabulary of `00-s3-pressure-test.md` §1. Their
conclusions are absorbed there; this document records the _arguments_ —
what was claimed, what broke under scrutiny, and what an external
proposal contributed — so the architecture document can cite findings
without re-arguing them. The working inputs (three prompting artifacts
formerly at the repo root: two handoff overviews and an external
LLM-authored architecture proposal) were deliberately deleted after
their content was absorbed; everything still needed from them is here or
in doc 00. Sources: `docs/references/estimator-theory.md`.

The governing observation, worth keeping in view for every future
architecture claim: in both rounds, **the cracks were in the adverbs,
not the nouns** — "canonical," "everything," "structurally clear,"
"automatically." The nouns survived; the claims of automaticity did
not. This is why doc 00 §1 carries a stated-limits paragraph, and why
the architecture document must too.

---

## Round 1 — the unification story under adversarial scrutiny

The initial story: _technique = probability measure with an evaluable
density; estimator = techniques + partition of unity; everything in
unbiased rendering is a Radon–Nikodym derivative; correctness is
structurally clear._ Deliberately attacked (the known LLM failure mode:
grand unifications that dissolve under scrutiny). Seven findings, ranked
by severity; each correction is now part of the vocabulary.

1. **"Extended path space as the canonical domain" was an overclaim.**
   The null-scattering extended space (Miller et al. 2019) restores
   evaluability of f in media — but the space itself depends on the
   chosen majorant, an estimator tuning knob. It is a _family_ of exact
   reformulations, one per majorant; the majorant belongs to the
   estimator, not the scene. It also collides with the flagged-open
   null-collision axis-addressing problem. Status downgraded from
   commitment to named open question.

2. **The point-process amendment is real but modest, and its variance
   theory does not lift.** Most motivating instances (BDPT (s,t) fans,
   hero-wavelength packets, photon populations, S³'s enumerable
   geodesics) decompose into finite families of one-sample techniques
   plus linearity of expectation — the classical reinterpretation is the
   same mathematics, done per-case. The residual value of the intensity
   view: one uniform statement of what a technique owes MIS, and clean
   handling of branch counts that vary with position. Unbiasedness lifts
   via Campbell's formula; the balance/power-heuristic optimality
   theorems do **not** — they assume independent one-sample techniques,
   and correlated families are a live research area (Grittmann et al.).
   The certificate survives; the variance guidance doesn't. Both facts
   are stated in doc 00 §1.

3. **"Everything is an RN derivative" is false at the weights.** The
   balance-heuristic weight is genuinely dΛᵢ/dΣΛⱼ, and the
   Metropolis–Hastings acceptance ratio is genuinely the RN derivative
   of the reversed pair measure against the forward one (Tierney 1998 —
   the general-state-space form path-space MLT needs). But the power
   heuristic is a variance-motivated deformation, not a derivative of
   anything, and optimal MIS weights can be _negative_ while summing to
   one (Kondapaneni et al. 2019). Defensible form: **the data
   correctness consumes are RN derivatives; the weights layered on top
   are free policy constrained by the partition of unity.**

4. **Certificates do not compose.** Combining individually-certified
   components (chains + resampling, merging + connections, RR + NEE
   density accounting) has historically required a new proof each time —
   VCM and GRIS are papers for exactly this reason. The certificate
   framework is a **proof-obligation generator, not a proof generator**;
   executable checks (partition-of-unity asserts) verify necessary
   conditions of one species, not correctness in general.

5. **The vertex/segment factorization has named straddlers.** Shading
   normals break the factorization outright (geometry injected into
   scattering, symmetry destroyed — the dormant adjoint machinery is the
   documented apology); BSSRDF aggregation is a nonlocal "vertex"
   (factorization survives only by resolving subsurface into genuine
   sub-paths); classical free-flight sampling entangles segment and
   vertex (repaired by the null-scattering formulation). A theorem for
   physical transport, with documented violations for artist models.

6. **Replay collides with adaptive state.** Path guiding and temporal
   reuse make the sampler map depend on learned distributions or
   history. The invariant restates as: a path is a pure function of
   (sample coordinate, **versioned auxiliary state**), and the version
   is part of path identity — otherwise the microscope silently loses
   the ability to reproduce what the renderer did. Trigger: the first
   guiding or reuse occupant.

7. **Delta-stratum matching is a lemma, not an axiom.** That a
   technique's density carries the same delta content as f on its
   support must be _proved_ per technique (Veach's zero-weight care at
   pinhole/delta-light strategies is where this bites). It enters the
   technique contract as an obligation.

**What survived intact:** the seven-layer tower; Campbell-unbiasedness
and the technique obligation (evaluable intensity, per stratum,
canonical measure); MH-as-RN-derivative; the profile criterion; the
correctness conditions for linear estimators (coverage + partition of
unity + honest densities), now explicitly one species' certificate.

---

## Round 2 — the external proposal, adjudicated

An external architecture proposal (LLM-authored, written without
repository context; since deleted) was refereed against the built
system. It converged independently on our skeleton — integral/estimator
separation, propagator-supplied Jacobians, foreign-path densities,
partition-of-unity asserts, canonical-measure convention — which is
evidence the skeleton is real. Its divergences were uniformly in one
direction: trusting composition and unification more than scrutiny
supports. Since the source is gone, the adopted ideas are recorded here
in full, not merely by verdict.

### Adopted, with refinements

1. **The single canonical integrand, repaired.** Original: "one f_j
   evaluator, every estimator calls it." As stated, false or vacuous
   (estimators accumulate factors incrementally). Repaired invariant:
   f_j has a single _definition_ (factor evaluators + one composition),
   and the executable identity test is `incremental throughput product
   == Contribution(path)` on any traced path. The anti-rot warning is
   worth keeping verbatim: _do not let two techniques grow subtly
   different integrands — it is the most common way research renderers
   rot._ (The four-copy BSDF-branch situation flagged for the accretion
   audit is the larval stage of this disease.)

2. **The W_e pixel cut.** W_e is the only pixel-dependent factor of
   f_j — the rigorous scene/camera boundary, and why one light subpath
   splats across many measurements. Now in doc 00 §1.

3. **Storage is dictated by the family of competing densities, not by
   the integrand.** ("The integrand is cheap.") A sharper statement of
   the profile criterion: a profile must carry exactly the densities the
   active estimator's weights need at connection time; everything else
   is recoverable.

4. **The assembly-layer contract check.** Before a program runs, a
   TypeScript layer verifies: every technique in an MIS set exposes a
   foreign-path density in the canonical measure; the single-integrand
   invariant holds; the program's bias status is computed and reported.
   This is the practical face of the certificate taxonomy — the
   obligation checker.

5. **Branded measure types.** `Density<SolidAngle>` vs
   `Density<AreaProduct>` as TS brands, so mixing measures without a
   propagator-supplied conversion is a type error. Honest boundary: this
   polices the orchestration layer, where MIS/BDPT measure bugs actually
   live; it cannot police WGSL arithmetic.

6. **Per-component bias labels** on a three-element lattice (unbiased /
   consistent / biased), including on _connection operators_
   (shortest-geodesic-only connection is a biased operator under
   focusing geometry — a good concrete certificate). The proposal's
   fold rule ("program is unbiased iff all components are") is
   **demoted**: unsound as an algebra (Round 1, finding 4), retained as
   a necessary-condition display in the assembly layer.

7. **Manifold NEE as a constraint submanifold.** Specular-constrained
   paths form a submanifold of Ω cut out by half-vector alignment; MNEE
   is Newton's method on it, and the constraint Jacobian is the RN
   derivative converting the induced measure to area measure. Deserves a
   named home rather than bespoke code; autodiff of those Jacobians is
   the pivot of the tooling decision (below).

8. **The tooling staircase.** Keep hand-writing both backends; the
   golden-vector first attempt it recommends is, in spirit, the parity harness
   we already run (named here as a durable artifact); build no
   home-grown IR. When propagator count makes twin duplication hurt, run
   a focused Slang spike, decided by whether autodiff'd manifold
   Jacobians are on the roadmap. **Amended with the independence
   caveat:** if Slang ever wins, it replaces the hand-written WGSL
   _only_ — the f64 reference stays independently hand-written forever,
   or the twin's cross-validation collapses into an echo (one source =
   correlated bugs pass silently; and "one source, two precisions"
   cannot express the f32-specified decision-input discipline).

### Rejected, with reasons

1. **Its technique interface** (`pdf(path)`, evaluable, area-product
   measure): **deltas appear nowhere in the proposal** — the interface
   is undefined on paths through a mirror, a dielectric, or into a
   pinhole, i.e., half the current scene census. Disqualifying as
   written; the stratum signature is the repair.
2. **"Estimator layers may diverge; GPU-converges-to-reference is the
   unbiasedness test."** A regression from the built same-seed
   per-pixel bridge (~1e-6): statistical convergence testing cannot
   catch small bias below the noise floor at feasible sample counts,
   and surrenders the fork protocol. We own a microscope; the proposal
   offers a telescope.
3. **The "one seam under four names" collapse.** Its four framings
   (math, optics, backends, tooling) are three different cuts: the
   pixel cut lives _inside_ the integrand, and estimator math is
   twinned domain math, not backend-shaped. Kept as separate
   observations; rejected as one seam.
4. **The bias fold as an algebra** (see Adopted 6 — kept as display
   only).
5. **"Start with unique-geodesic connect."** Regression against the
   already-built set-valued `Connection[]` contract, and it would gut
   Milestone 2's purpose (S³ was chosen _because_ antipodal
   multiplicity exercises set-valuedness with closed forms).
6. **The carried-frame decision made by rationale alone.** It conflates
   the materialized path record with the hot streaming record; the
   record/profile vocabulary dissolves the question (the transported
   frame is a field some profiles carry), and representation decisions
   await device-stamped measurement. Kept: its _reasons_ the field
   exists (reversal is a sign-bug factory; anisotropy and polarization
   need transported frames).
7. **One-source-both-backends IR** (see Adopted 8's caveat — the twin's
   independence is the first attempt).
8. **Machine-blindness as method.** Declaring the machine out of scope
   is legitimate for a definition core, but this project's history shows
   the machine terrain shaped _invariants_, not just representations
   (no recursion → paths-as-records; no float atomics → the film
   idioms). The organizing test we keep — "does this survive a
   numerically integrated segment on a machine with no recursion, no
   float atomics, no ray query?" — is strictly stronger than the
   proposal's geometry-only north star.

---

## What this record feeds

Doc 00 §1's stated-limits paragraph descends from Round 1. The
architecture document should: adopt the Round-2 items 1–8 as named
mechanisms; carry its own limits section (Round 1's lesson); and treat
any future claim of the form "X composes automatically" or "Y is
canonical" as a flag for the same adversarial treatment before it is
written down.
