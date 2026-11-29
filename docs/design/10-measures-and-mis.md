# 10 — Measures and MIS: scattering contracts, connection geometry, and weighting

**Status:** Partially implemented (2026-10-03): the three existing material
occupants use the explicit sample/transport contract. A CPU mixture fixture
now passes the composition checks below. Section 4's depth-cap correction is
also implemented in the CPU camera tracer and R0/R1/R2. General-purpose mixture
composition, measure brands, and configurable MIS remain proposed. The blanket
segment-rule proposal was withdrawn as the default plan after the review in
section 2. The subsequent offset-storage proposal is withdrawn and removed
from the work plan, not deferred.
Revised the same day after an adversarial review: it found a depth-cap bias
(section 4), a misreading of pbrt-v4 (section 2), and an under-specified test
(section 5). All three are corrected here.

Section 1 was subsequently revised with the owner: the agreed direction is
an explicit scattering/sampling contract over physical outcomes, including
continuous and atomic events. This replaces the original brand-only proposal.
Its implementation is separate from the estimator changes in sections 2–4.
The depth-cap correction was subsequently approved and tested separately;
the other estimator proposals still require their own review.

[The single-interface review](11-single-interface-transport.md) now fixes
the transport convention used below: camera radiance and forward power
require different transmission masses. The initial CPU/GPU implementation
and its passing single-interface tests are recorded there. General mixture
composition and measure brands below are not yet implemented.

## Context for an outside reader

Ariadne is a research path tracer with two implementations of the same
estimator:

- **The CPU reference** (`src/reference/`): TypeScript, f64, written to be
  obviously correct.
- **The GPU engines** (`src/engine/`): WGSL, f32. R0 runs the whole path in
  one kernel. R1 and R2 are wavefront engines that keep each path in a
  64-byte record between kernel launches.

The two are compared path by path ("the bridge"). The comparator
(`src/reference/compare-transcripts.ts`) diffs per-bounce transcripts at
measured tolerance scales. Every random decision reads a fixed, named sample
axis, so any path can be replayed from its key, or replayed with chosen
values through `OverlayProvider`.

A code review on 2026-10-03 produced a staged plan:

- stage 0: repo hygiene (done);
- stage 1: this document;
- stage 2: the camera connection;
- stage 3: emitters;
- stage 4: the light tracer's film;
- stage 5: materials;
- then an architecture document.

This document records four work areas, with their current status:

1. **Scattering and sampling have an explicit measure contract.** A material
   reports the scattering coefficient and the sampling density or mass for
   the resulting direction, with continuous and atomic cases distinguished.
   Measure types enforce the parts of this contract that they can express.
2. **Surface geometry and spawn origins — reviewed, implementation pending.**
   The former all-from-spawn-origin proposal changes the target integral.
   Section 2 distinguishes physical connection geometry from actual sampling
   geometry and records the counterexample.
3. **Proposed: MIS weighting becomes a parameter** of the reference integrator, so the
   estimator can be checked against itself.
4. **The depth-cap rule.** At the last bounce, NEE gets weight 1.

## Notation

- **x**: a vertex, the hit point the intersector returns. **n**: its
  geometric normal.
- **o**: the spawn origin for a departure on one side of the surface,
  `offsetOrigin(x, ±n)` (design/08, the Wächter–Binder offset). Every ray or
  connection leaving x on that side starts there. For the vertices MIS
  concerns (Lambertian, front side), o = `offsetOrigin(x, n)`.
  - Its size depends on the coordinates. |o − x| = 2⁻¹⁶ ≈ 1.5e-5 for
    components within 1/32 of zero (the floor at y = 0, the right wall at
    x = 0). It reaches ~1.6e-2 for coordinates beyond 512 (the ceiling at
    548.8, the back wall at 559.2).
  - For oblique normals, o − x is not parallel to n.
- **y**: a point on the emitter. **n_y**: its normal. **d**: the length of
  the segment to y.
- **ω_in**: the direction at x toward the previous vertex. The code calls
  this `wo`; the code's `wi` is the direction toward the light.
- **p_A**: a density with respect to area on a surface. **p_ω**: a density
  with respect to solid angle, _at a stated base point_.
- **J(o → y)** = ‖y − o‖² / cos θ_y, with cos θ_y > 0 since the light is
  one-sided. This is the area-to-solid-angle Jacobian,
  `Connection.areaToSolidAngle(cos θ_y)`, and p_ω = p_A · J.
- **D**: `maxDepth`. The integrator evaluates bounces 0 … D − 1.

## 1. The scattering and sampling contract

### Problem

Before the design/11 implementation, a continuous BSDF sample returned `f`
and `pdf`, while a delta sample returned their already-combined throughput
effect as `weight`. Densities are
plain numbers, with their measures expressed in names and comments. Adding
measure brands would catch some mistakes, but would leave two questions
unanswered: what outcome the probability describes, and how scattering and
sampling remain separate at singular events.

### Mathematical objects

Fix a scattering context c: surface point, normal, the given direction,
wavelengths, and transport convention. Let E_c be its space of continuation
directions. For each wavelength λ, the scattering operation in this convention
is represented by a nonnegative finite measure K_c,λ on E_c. The sampler has a probability measure P_c on the same
space. The scattering operation and its one-sample estimator are

```latex
I_\lambda = \int_{E_c} h_\lambda(\omega)\,K_{c,\lambda}(d\omega),
\qquad
\widehat I_\lambda = h_\lambda(\omega)\,
  \frac{dK_{c,\lambda}}{dP_c}(\omega),\quad \omega\sim P_c.
```

Here h is the continuation quantity: incoming radiance for a camera
scattering operation, or a downstream response per unit power for a forward
power operation. K depends on that convention; its masses are not universally
power fractions.

The estimator requires K_c,λ ≪ P_c for every active wavelength lane, and
integrability of the quantity being estimated. The sampling law is shared
by the lanes; the scattering measure and multiplier are spectral. This is
the current scalar, non-polarized, wavelength-preserving transport model.

K is not a probability law. Its mass describes scattering, whereas P's mass
describes an algorithmic choice. Their Radon–Nikodym derivative is the
throughput multiplier. A reference measure μ is a representation of these
objects: if K = k μ and P = p μ, the multiplier is k/p, P-almost everywhere.
The reference measure and the context must be the same in numerator and
denominator.

Sampling failure is not implicit renormalization. When a sampler can return
no continuation, include a termination outcome ⊥ with K({⊥}) = 0; P includes
its probability. Densities on successful outcomes remain unconditional on
success. Roulette similarly retains its survival probability and compensates
the surviving contribution. Neither is implemented by silently conditioning
P on the successful outcomes.

### Decision: the outcome is the physical direction

A material sample reports the **full scattering coefficient and full
sampling density or mass at the resulting direction**. The internal branch
chosen to produce it is retained separately for replay and diagnostics.

If branch j is selected with probability α_j and samples from P_j, the
direction law is P = Σ_j α_j P_j. If the physical scattering law is
K = Σ_j K_j, both sums include every component contributing at the reported
outcome. The sampling probabilities α_j are not automatically the physical
coefficients of K_j.

The law of the labeled outcome (j, ω) is instead
P̃({j} × A) = α_j P_j(A). It is valid to build an estimator on that larger
space, with a matching lifted scattering measure, but that is **not this
material interface's contract**. A selected branch's joint density must not
be used as the denominator for the full, unlabeled scattering coefficient.

Consequently the original generic `afterChoice` helper is withdrawn. Its
product is valid on a labeled disjoint union; returning only `Density<M>`
conceals whether that label has been retained or marginalized. Light
selection will specify its own outcome space when multiple emitters arrive.

### Continuous and atomic cases

The initial implementation supports a solid-angle absolutely continuous
part and finitely many atoms. Suppressing c and λ:

```latex
K = k\,\sigma + \sum_{a\in A} m_a\,\delta_a,
\qquad
P = p\,\sigma + \sum_{a\in A} q_a\,\delta_a.
```

Here σ is ordinary solid-angle measure and A is the finite set of distinct
atomic directions needed by either law. Termination, when present, is an
additional outcome. Relative to μ = σ + Σ_a δ_a, the continuous coefficients
are k and p away from A, and the coefficients at a are m_a and q_a. The
multiplier is k/p for a continuous event and m_a/q_a for an atomic event.
No further cosine or geometric Jacobian multiplies an atomic mass ratio.

The material result has two cases with these semantic fields (field names
are descriptive, not an additional implementation committed by this doc):

| Case       | Outcome                             | Scattering quantity, per lane     | Sampling quantity                            | Multiplier |
| ---------- | ----------------------------------- | --------------------------------- | -------------------------------------------- | ---------- |
| Continuous | direction in E_c                    | k = f · abs(n · ω), relative to σ | p = dP_ac/dσ, including branch probabilities | k/p        |
| Atomic     | identified atom a and its direction | m_a = K({a})                      | q_a = P({a})                                 | m_a/q_a    |

The conventional BSDF value f may still be exposed for evaluation and
inspection. It is not k: k already includes the projected-solid-angle
factor. The interface must make that distinction explicit so a consumer
cannot apply the cosine twice. An optimized multiplier may be returned as a
derived value, but cannot be the only recoverable scattering/sampling data.

Evaluation must make the same distinction. Evaluating the continuous part
at a direction does not evaluate an atomic mass there. Atomic evaluation
names the deterministic scattering constraint and its context; `reflect`
or a private branch index alone is not a globally meaningful atom identity.
Components with the same atom are combined. Identity comes from the
material's mathematical construction, not a floating-point angular
tolerance that would give an atom an artificial cone of support. The first
implementation uses the existing mirror and refraction constructions and
explicitly shared atom identities in mixed-material tests; it need not solve
equality of arbitrary direction-generating programs.

An absolutely continuous proposal assigns zero mass to an atom, even if its
ordinary density happens to be nonzero at that direction. Thus the current
continuous NEE proposal cannot sample a mirror atom. This does not justify
a universal rule that atoms never participate in MIS: two proposals assigning
mass to the same atom can compete there. Comparisons require a common outcome
and reference measure, not merely two values tagged `discrete`.

### Four worked occupants

All formulas below are per wavelength, at a fixed valid context. They
specify exact-arithmetic equivalence; a code migration must separately check
floating-point regrouping.

1. **Lambertian.** On the front hemisphere, k(ω) = ρ cosθ/π and
   p(ω) = cosθ/π. Their ratio is ρ. This is the current `f · cos / pdf`
   update with f = ρ/π, expressed through the common contract.
2. **Mirror.** At the reflected direction a, m_a = r and q_a = 1. The
   ratio is r, the current mirror weight. Both quantities are finite.
3. **Smooth dielectric.** With tint t and relative index
   η = n_next/n_previous along the constructed walk,
   the current radiance convention gives masses m_r = tF and
   m_t = t(1 − F)/η² at the reflected and transmitted directions.
   The current proposal uses q_r = F and q_t = 1 − F. Ratios on sampled
   branches are t and t/η², as today. At total internal reflection only
   reflection is sampled; no 0/0 transmission ratio is evaluated. These
   physical masses would stay fixed if the proposal probabilities changed.
   For forward power transport the transmission mass is instead t(1 − F),
   giving multiplier t with the same proposal. Transport convention is part
   of the context; [design/11](11-single-interface-transport.md) derives both
   formulas; the light tracer now requests the latter explicitly.
4. **Diffuse plus mirror.** Choose a physical diffuse fraction a and a
   sampling diffuse probability b independently, with 0 < a,b < 1:
   K = aρ(cosθ/π)σ + (1 − a)rδ_r and
   P = b(cosθ/π)σ + (1 − b)δ_r. The continuous multiplier is aρ/b;
   the mirror multiplier is (1 − a)r/(1 − b). Changing b changes sampling,
   not K. At the mirror atom the diffuse part contributes zero mass.

The mixed material is a CPU contract fixture, not a new production material
or a new GPU material tag. It exercises composition before the interface is
used by more materials.

### Composition check results (2026-10-03)

Implemented in
[`MixedMaterialFixture`](../../tests/materials/fixtures/mixed-material.ts)
and [`mixture.test.ts`](../../tests/materials/mixture.test.ts): **20 passing
checks**, using the production Lambertian, Mirror, and `bsdfSampleWeight`.
Physical components and proposal branches are separate lists. Proposals may
sample a cosine hemisphere, a uniform hemisphere, the known mirror atom,
or termination. The same checks exercise radiance and power contexts; these
reflection-only materials have the same coefficients in both.

The basic physical mixture is a = 3/8 diffuse and 5/8 mirror, with spectral
reflectances that differ in all four lanes. The diffuse sampling probability
varies independently over 1/8, 1/2, and 7/8. The expected response agrees with
the analytic integral for both h = 1 and
h(ω) = 1 + ω_z² + 0.2ω_x. At n = (0,0,1), wo = (0.6,0,0.8), the latter is
1.5aρ + 1.52(1 − a)r. Expectations use deterministic quadrature over the
known proposal laws, not the reported density as an integration weight.
Separate stratified checks verify branch counts and directional moments.

The checks also establish, for this fixture:

- Duplicating a continuous or atomic proposal leaves the reported full
  density/mass and multiplier unchanged at the same outcome.
- Different overlapping continuous proposals contribute their weighted
  densities regardless of which branch generated the sample. Physical
  continuous components likewise contribute their full sum.
- Two mirror components and two mirror proposals sharing one reflection
  construction contribute summed scattering masses and sampling masses.
  The positive continuous density evaluated at that direction contributes
  **zero atomic mass**.
- A proposal with a 50% termination branch retains unconditional success
  densities/probabilities and the same expectation. Zero-probability
  branches are skipped; proposals omitting nonzero scattering are rejected,
  including omission affecting only one spectral lane.

As negative controls, replacing the full continuous denominator with the
selected branch's joint density caused four tests to fail. Replacing the
summed atomic probability with the selected branch's probability caused
four tests to fail. Both deliberately incorrect variants were removed;
there are no expected-failure marks in these tests.

**What this does not establish:** The sample-return representation supports
these totals, but `Material.evaluate` only exposes continuous evaluation.
A generic mixer cannot yet ask an arbitrary component for its scattering
mass and sampling probability at another component's atom. The fixture has
an explicit `evaluateAtom(context, atom)` operation, with a locally shared
token for reflection about the same context normal. It obtains each Mirror
component's mass from that known deterministic material. This is not a
production atomic-query API or a method for discovering arbitrary coincident
atoms. General composition needs that query and identity contract first.
No production material, GPU tag, or estimator was changed for this check.

### Types and module boundary

`src/measure/` will contain the small scalar vocabulary and explicit
continuous-density conversions. Materials own K, P, mixture aggregation,
and atom identities. The integrator consumes their results. This is not a
runtime library for arbitrary measurable spaces or symbolic measures.

- **Measure brands remain useful.** Area, solid-angle, and wavelength
  sampling densities are distinct types. Probability masses are distinct
  from continuous densities and from scattering masses. The continuous and
  atomic material cases are a tagged union, so an atomic probability cannot
  enter an ordinary solid-angle MIS call accidentally.
- **Brands are not the whole contract.** The producing operation and its
  arguments identify the outcome space, conditioning context, and atom when
  applicable. A scalar brand alone proves neither common base point nor
  common support. Replay must retain or reconstruct that context.
- **Construct at producers.** Constructors for densities and masses live
  at the mathematical producing sites; ordinary arithmetic does not silently
  assert a new measure. A sum such as `wavelengthPdfSum` is an estimator
  denominator assembled from density evaluations, not a normalized sampling
  law in its own right.
- **Conversions name their geometry.** On a regular one-to-one surface to
  direction map, p_ω = p_A J and p_A = p_ω/J, with J = dA/dω supplied by
  the connection. This is a pushforward between outcome spaces. These
  continuous formulas do not turn an atomic mass into a solid-angle density.
  Non-injective maps require summing preimages; they are not implemented by
  blindly multiplying one density by a Jacobian.
- **Type checks must resist widening.** `NoInfer` is useful for binary
  density operations, but does not protect an already union-typed input.
  Compile-only tests must cover mixed measures and widened unions. The exact
  signatures are chosen to pass those tests, not presented as a proof of the
  full mathematical contract. Cast restrictions do not by themselves prevent
  union widening.
- **Scope.** The first contract implementation is CPU-side in domain modules
  and both reference consumers, with semantic parity maintained in WGSL.
  No new queue fields are required: omitted quantities may be reconstructed.
  Transcript numbers may remain unbranded, but any newly recorded quantity
  must identify whether it is a continuous coefficient or an atomic mass.

Singularity is relative to a reference measure and is not synonymous with
atomicity. Measures on curves or constrained path manifolds are not covered
by this initial two-case representation. The general K/P account allows
them; adding one requires its support, reference measure, sampling law, and
evaluation contract. A generic `singular` flag would not supply those facts.

### Acceptance checks for this contract

These checks are independent of the segment rule and the MIS weighting
experiments below:

1. **Known materials.** Recover the existing Lambertian, mirror, and
   dielectric multipliers, including entering/exiting transmission and total
   internal reflection. Verify separately the scattering coefficients and
   the sampling densities or masses; checking only their ratio is insufficient.
2. **Mixed material.** For L = 1, the diffuse-plus-mirror example integrates
   to aρ + (1 − a)r for every valid b. Check the analytic expectation and
   sampling frequencies. Include a nonconstant L to exercise directions.
3. **Duplicate sampler.** Replace any proposal P_0 with an equal mixture of
   two identical copies, leaving K fixed. At the same physical outcome, the
   reported marginal density and multiplier must be unchanged. Test both
   a continuous proposal and two branches sharing one mirror atom. The
   incorrect selected-branch denominator is half the correct value and must
   fail this check. Path-by-path random-number consumption need not match.
4. **Overlapping continuous proposals.** For two different proposals with
   common support, the returned density is αp_1 + (1 − α)p_2 whichever
   branch generated the direction. Sample and evaluate must agree.
5. **Support and termination.** Atoms have no continuous probability mass;
   zero-probability branches are never divided by; a proposal omitting a
   nonzero part of K is rejected as an invalid sampler for this contract.
   A controlled sampler that fails with known probability must retain its
   unconditional success density and still give the correct expectation.
6. **Types.** Reject area/solid-angle mixing, mass/density mixing, and
   scattering/sampling substitution, including through widened inputs.

### Sources and the choice made here

- [Veach 1997](https://graphics.stanford.edu/papers/veach_thesis/), chapter 3
  appendix B and chapter 5 appendix A, are the references for measure-based
  radiometry and general Dirac distributions. The K/P notation here states
  this document's local contract, not a claim about a particular source API.
- [PBRT, Sampling Reflection Functions §14.1.2](https://pbr-book.org/3ed-2018/Light_Transport_I_Surface_Reflection/Sampling_Reflection_Functions#FresnelBlend)
  evaluates the full diffuse/glossy mixture density after either component is
  sampled. This corroborates the marginal-direction choice.
- [PBRT, Dielectric BSDF](https://pbr-book.org/4ed/Reflection_Models/Dielectric_BSDF)
  retains scattering factors and branch probabilities separately, including
  the radiance transmission factor. Its algebra corroborates the dielectric
  example; the explicit continuous/atomic result contract is Ariadne's choice.

## 2. Surface geometry and numerical ray origins — review

**Review outcome (2026-10-03): the previous blanket segment-rule proposal
is withdrawn as the default implementation plan.** It defines a consistent
local *shifted* integral under restricted assumptions, but that is not the
original surface integral. Partitioning sampling weights exactly is not
sufficient to identify the quantity being estimated. No runtime geometry
or ray-offset arithmetic was changed during this review.

### What the code actually does

Let x be the reconstructed surface point, o its offset spawn origin, and y
an emitter hit or sampled emitter point. In floating point x is itself an
approximation to the geometric surface; it is not an exact-real position.

| Calculation | CPU / R0 | R1 / R2 |
| --- | --- | --- |
| NEE direction, material evaluation, distance, source cosine | x → y | x → y |
| NEE visibility query | o → y | o → y |
| BSDF direction sampling | Material at x; direction traced from o | Same |
| Emissive-hit light PDF: distance | x → y | o → y |
| Emissive-hit light PDF: source cosine | Incoming ray from o | Incoming ray from o |

The CPU/R0 emissive calculation is therefore a hybrid even before comparing
it with wavefront: its distance is from x but its source cosine is from
the ray leaving o. Wavefront stores o as the record position and has lost
x by this point. Both light tracers project actual emission/hit points onto
the camera and use their offsets for visibility only.

Relevant code: `src/reference/integrator.ts`,
`src/engine/r0-megakernel.wgsl`, `src/engine/wavefront-shade.wgsl`, and both
light integrators. `SCALE_PDF_OFFSET_ORIGIN` in the transcript comparator
explicitly tolerates part of the CPU/wavefront difference. Agreement within
that tolerance does not establish one common estimator.

### The target and the proposal are different objects

For one unoccluded reflection, fix x, its normal, and the previous path.
In source-area measure the intended integrand is

```latex
F_x(y) = f_s(x;\omega_{prev},\omega_{x\to y})
         |n_x\cdot\omega_{x\to y}|\,L_e(y,-\omega_{x\to y})
         \frac{|n_y\cdot\omega_{y\to x}|}{\|y-x\|^2}.
```

Visibility must also be included for a general scene. This expression is
about scattering and propagation between surface points.

The implemented BSDF sampler draws a direction with density p_omega, then
traces it from o. For a fixed o, a planar visible emitter, and a regular
one-to-one direction-to-hit map, its actual source-area proposal is

```latex
q_B(y) = p_\omega(\omega_{o\to y})
         \frac{|n_y\cdot\omega_{y\to o}|}{\|y-o\|^2}.
```

The area-light proposal is q_L(y) = 1/A. These densities can be compared
in the same area measure even though their construction uses different
points. To estimate the *surface* target exactly in this restricted model,
the contributions would be `w_L F_x/q_L` and `w_B F_x/q_B`, with
`w_L + w_B = 1` on their shared support. Actual proposal geometry belongs
in the denominator; it does not force the numerator to become a different
physical integrand.

This is not a ready general-purpose fix. Offsets can change visibility and
support, while ideal specular events need their own analysis. A change of
continuous density cannot recover an occluded or unsampled path. Simply
changing the MIS PDFs, while leaving the existing BSDF throughput alone,
does not implement the formula above either.

### What the former proposal establishes, and what it does not

Moving NEE direction, cosines, distance, and light emission evaluation to o
makes its local integrand agree with the one obtained by tracing the BSDF
direction from o. Under the planar/common-visibility assumptions this can
make the local expectation independent of the MIS heuristic. That part of
the draft's argument is valid.

It estimates F_o, however, not F_x. The distinction cannot be dismissed as
merely a different way of computing the same integral. The offset magnitude
depends on floating-point coordinates; using it in the physical kernel can
make translating a scene change its target brightness.

Nor does an outgoing-only offset automatically define one reversible
connection rule for camera and light walks. For facing points at z = 0 and
z = 2, the current spawn function moves the lower point to `2^-16` and the
upper point to `2 - 2^-15`. The effective gaps are different when the same
pair is traversed in opposite directions. Their on-axis geometry factors
are approximately `0.250003814741` and `0.250007629569`, instead of the
physical factor `0.25`. A local camera-side MIS identity does not prove a
common camera/light transport model for this modified rule.

Finally, an `O(|o-x|/distance)` error estimate needs smooth integrands,
adequate separation, and control of grazing angles. It is not a uniform
bound across visibility changes, silhouette boundaries, tiny gaps, or
singular scattering. The earlier draft overstated this bound's scope.

### Reproducible stress case

Run `node --import tsx scripts/review-offset-geometry.ts`.

A 2×2 square emitter, one unit above a parallel diffuse receiver, emits
radiance 2. The receiver reflectance is 0.6. Its center radiance, calculated
in closed form, is `0.664951708775`. Translate the entire scene from receiver
z = 0 to z = 1024 without changing any relative positions. All coordinates
used for this displacement are exactly representable. The physical answer
is unchanged, but the real production spawn offset grows from `2^-16` to
`0.03125`.

The script integrates the production CPU tracer's recorded contributions
using deterministic quadrature. Alternative MIS weights and the wavefront
PDF formula are evaluated as f64 replays; they are **not GPU measurements**.
Quadrature refinement from 16×16 to 32×32 changes the reported integral
values by less than `1.4e-9`.

| Local calculation | Receiver at z = 0 | Receiver at z = 1024 |
| --- | ---: | ---: |
| Physical target | 0.664951709 | 0.664951709 |
| NEE alone, removing its MIS weight | 0.664951709 | 0.664951709 |
| BSDF hits alone, removing their MIS weights | 0.664960668 | 0.683523897 |
| Current CPU power weights | 0.664953989 | 0.669656742 |
| Balance-weight replay of CPU terms | 0.664954731 | 0.671187553 |
| Wavefront-formula replay | 0.664959854 | 0.682205666 |
| Former all-from-o proposal, local integral | 0.664960668 | 0.683523897 |

The last row agrees with the shifted-gap closed-form answer to quadrature
accuracy, but differs from the physical answer by about 2.8% in the
translated case. This is deliberately a stress case, not an estimate of
error in Cornell images. It demonstrates why perfect local MIS agreement
is an insufficient acceptance criterion. The script also illustrates the
restricted area-measure reweighting above, recovering F_x with either power
or balance weights; this is an algebraic diagnostic, not a production fix.

### What other renderers establish

The source checks were repeated on 2026-10-03.
[PBRT's PathIntegrator](https://github.com/mmp/pbrt-v4/blob/master/src/pbrt/cpu/integrators.cpp)
nudges the context used by `SampleLd` for reflection-only or
transmission-only BSDFs, while recording the surface interaction as
`prevIntrCtx` for a later emissive-hit PDF.
[Mitsuba's path integrator](https://github.com/mitsuba-renderer/mitsuba3/blob/master/src/integrators/path.cpp)
uses surface interactions for emitter sampling and the competing emitter
PDF, and spawns the continuation ray separately. These implementations
illustrate numerical choices; neither proves that moving all Ariadne
transport geometry to its offset origin preserves its intended integral.
The earlier draft's claim that PBRT's mismatch is negligible was not backed
by a measurement here and is withdrawn.

### Closed proposal: offset storage (2026-10-03)

Codex proposed retaining both the surface point and the offset ray origin
without adequately explaining or justifying the need. This poorly explained
idea is withdrawn at the owner's request. Storage expansion, reconstruction
alternatives, and the associated decision process are removed from the work
plan, not deferred. The current record and ray-offset implementation remain
unchanged. The analysis above is historical investigation, not an instruction
to pursue that proposal.

## 3. Weighting as a parameter

### Decision

`tracePath(…, { mis })`, with `mis: 'power' | 'balance' | 'preferLight' |
'preferBsdf'` and `'power'` as the default. For the two densities p_L and p_b
of one emitter point, in a common measure:

| `mis`         | w_L (NEE)               | meaning                        |
| ------------- | ----------------------- | ------------------------------ |
| `power`       | p_L² / (p_L² + p_b²)    | today's default (Veach, β = 2) |
| `balance`     | p_L / (p_L + p_b)       | the balance heuristic          |
| `preferLight` | 1 where p_L > 0, else 0 | pure light sampling for direct |
| `preferBsdf`  | 0 where p_b > 0, else 1 | pure BSDF sampling for direct  |

In every case w_b = 1 − w_L, as a mathematical statement. The
implementation computes each site's weight from its own call, exactly as
today: `powerHeuristic(p_b, p_L)` at the emissive hit and
`powerHeuristic(p_L, p_b)` at NEE. That keeps the default bit for bit.

**Degenerate cases.** Weights are taken over the strategies that can produce
the path:

- If only one density is positive, that strategy gets weight 1.
- If the previous vertex is delta, or is the camera, NEE cannot produce the
  path. Then p_L = 0 and the emissive hit gets weight 1 under every option.
  Today's `prevWasDelta` branch is exactly this case and is unchanged.
- At the last bounce, the BSDF strategy cannot produce the path, so NEE gets
  weight 1 (section 4).

### Why a heuristic, not strategy on/off switches

Turning the BSDF strategy "off" would also drop the paths only it can
produce, such as the light seen in the mirror, and the estimator would
converge to something else. Every option above is a partition of unity over
the strategies that can produce each path. Independence from these weights
requires a common target integrand and the actual proposal densities, as
section 2 explains. A passing consistency test alone cannot establish that
the target is the intended surface integral.

The parameter lives only in the reference integrator. It is an instrument for
checking the estimator, not a rendering feature, and the GPU needs no twin of
it.

## 4. The depth-cap rule

### The defect

Before the correction, `tracePath` ran NEE at the last bounce, D − 1,
weighted by w_L. Its BSDF
counterpart would be the emissive hit at bounce D, which the loop never
evaluates. So paths of D + 1 segments are produced only by NEE, and only a
w_L share of them is counted. The wavefront engines behave the same way.

Scratch measurements on cornell-blocks:

- The full last-bounce NEE term is 12.8% of mean luminance at D = 2, 2.8% at
  D = 4, and 0.17% at D = 8.
- The original power default lost the (1 − w_L) share of it: ~9e-5 of mean
  luminance at D = 2 and ~2e-6 at D = 8.

pbrt-v4 and Mitsuba 3 avoid the defect by skipping NEE at the last bounce.
pbrt runs `if (depth++ == maxDepth) break;` before `SampleLd`; Mitsuba gates
NEE on `depth + 1 < max_depth`.

### Decision

At the last bounce, NEE gets weight 1: the competing BSDF-hit strategy
cannot run. Earlier NEE contributions retain their existing MIS weights.
An emissive hit on the final iteration also retains its existing weight:
its competing NEE sample occurred at the previous vertex and did run.

**Why weight 1 rather than skipping NEE:** the light tracer's depth
convention also reaches D + 1 segments, because its vertex at bounce D − 1
connects to the camera. Keeping final-bounce NEE lets both tracers include
the same one-reflection contribution in the diffuse test scene at D = 1.
Skipping it would remove that contribution from the camera tracer.

This is a statement about terminal connections NEE can sample, not a claim
that every path of up to D + 1 segments is covered. A terminal specular
connection is outside ordinary NEE's support, and the two tracing families
do not generally have identical support in scenes containing ideal specular
surfaces. The implementation retains the existing surface-hit iteration
limit rather than introducing a new universal path-length convention.

### Implementation and regression check

Implemented on 2026-10-03 in `src/reference/integrator.ts`,
`src/engine/r0-megakernel.wgsl`, and `src/engine/wavefront-shade.wgsl`.
Only NEE's final-iteration weight changes; the light tracer has no competing
NEE/BSDF-hit pair and needs no correction here.

`tests/reference/diffuse-reflection.test.ts` now checks the independent
one-reflection answer at depths 1, 2, and 3. Depth 1 uses NEE alone; the
other depths include both strategies. Four tests failed before the fix,
including the full depth-one render. They pass with the correction.
An additional mirror-then-diffuse path verifies that the rule applies at a
later vertex too. The fixed-seed full render check compares both tracers
with analytic pixel averages at depths 1 and 2, rather than comparing only
the tracers to each other.

GPU verification on Apple Metal 3 / Chrome 154 used the same 3×3 fixture
at both depths, 1,024 samples/waves each. R0/R1/R2 recorded NEE weight 1
at depth 1 and the ordinary power weight at depth 2. Their rendered pixels
agreed with the CPU within `7.1e-7` absolute; LT remained within `3.3e-6`.
No GPU validation errors occurred. The complete CPU suite passed 167 tests.

## 5. Verification

### Original proposed estimator tests (require revision after section 2)

The following is historical proposal material, not the current acceptance
plan. Section 2 adds a necessary surface-target oracle: weight sums and
heuristic agreement alone are insufficient. Section 4 records the depth
regressions that have actually been implemented.

Section 1's contract checks are the acceptance gate for the measure work.
The following tests additionally cover the separate estimator proposals:

1. **Type-level integration.** A compile-only test file in which mixing
   measures must fail: `@ts-expect-error` on a `powerHeuristic` call given an
   area density and a solid-angle density, on passing a solid-angle density
   where an area density is required, and on passing an atomic mass to a
   continuous-density heuristic. Include widened-input cases from section 1.
2. **Partition of unity, deterministic.**
   - **Scene:** the direct-light scene, with the floor raised off the
     coordinate plane (to y = 100). The offset then takes its ulp branch, and
     today's miss grows to ~4e-8, a clear signal. A geometry with w_L near
     0.5 would sharpen it further.
   - **Setup:** take the NEE sample y at bounce 0. Replay the same path with
     the bounce-0 BSDF axes (`BsdfU`/`BsdfV`, axes 9 and 10) overridden
     through `OverlayProvider`, so the BSDF sample takes ω_o→y.
     - Recompute o from the transcript's hit with `offsetOrigin`, and get the
       sample values from the inverse of the cosine warp.
     - Keep the values in f64; `OverlayProvider` does not quantize. Values
       rounded to f32 would hide the effect.
     - Overriding axes 9 and 10 leaves the light axes untouched, so y replays
       exactly.
   - **Plumbing:** call `tracePath` directly with a
     `SampleStream(OverlayProvider)` and a minimal observer.
     `renderSample` hard-codes `HashProvider`, and `TranscriptBuilder` needs
     the sample-level hooks.
   - **Pass criterion:** read NEE's weight at bounce 0 and the emissive hit's
     weight at bounce 1. |w_L + w_b − 1| ≤ 1e-12.
   - **Write it first as `it.fails`** against today's code, to show it has
     the power to see the defect. Scratch runs measured 1.3e-10 to 3.2e-10
     today on the y = 0 floor, and ≤ 2.2e-16 under the rule.
3. **Estimator consistency, statistical.**
   - **What:** the four weightings converge to the same mean luminance on
     (a) the direct-light scene, (b) cornell-blocks (multi-bounce), and
     (c) the Cornell spheres scene (delta vertices), each at D = 2 and D = 8.
     The depth-cap rule makes small D a sharp test.
   - **Statistics:** the estimates share sample keys and are highly
     correlated, so compare **paired per-sample differences**. Pass when
     each mean difference is within 4 standard errors of the paired
     difference. Seeds are fixed, so the test is deterministic. Sample
     counts are set by a ≤ 10 s budget and recorded in the test.
   - **Power check, once, recorded in experiment 010:** a planted error must
     fail the test. The planted error is dropping cos θ_y from the density
     NEE divides by. An error confined to the weights is invisible by
     design, because any partition of unity is unbiased.

### Historical experiment 010 predictions — superseded, not an execution plan

These predictions concern build plan B only, using the completed measure
contract migration (A) as the baseline. Any numerical changes from A are
checked and recorded separately. The earlier scratch measurements quoted
below remain historical review evidence, not new measurements of A.

1. **CPU, same seed, segment rule only, D = 8:** mean per-pixel relative
   change 1e-5 to 1e-4, maximum ≤ 1e-3. Mean luminance within noise.
   - The largest changes fall on faces that see the light at grazing
     incidence, and on surfaces with large coordinates (bigger offsets). They
     do not fall at contact regions, since the floor's offset is 1.5e-5.
   - Honesty note: a scratch CPU run during review (cornell-blocks, 32² × 8
     spp) measured a mean of 3.5e-5 and a maximum of 3.3e-4. This prediction
     is informed, not blind.
   - The depth-cap rule's effect is separate: ~2e-6 of mean luminance at
     D = 8, per the scratch figures above.
2. **CPU ↔ wavefront bridge (R1, R2):** the difference in the emissive-pdf
   field falls to the ordinary `SCALE_PDF`. Delete the comparator's
   `wavefrontB` option (also passed in `src/reference-app/microscope.ts`),
   `SCALE_PDF_OFFSET_ORIGIN`, and design/06 part 2's annotated exception; the
   bridge still passes.
3. **CPU ↔ R0 bridge:** unchanged in quality, since both sides move together.
4. **Light tracer:** bit-identical on both sides. It is the control: it has
   no light NEE and no MIS, and its camera connection is untouched in this
   stage.
5. **The light tracer = path tracer equality gate** (cornell-blocks, 12² ×
   64 spp, 5% band; it read 0.974 at experiment 009): stays in band. At a
   fixed depth the old proposal assumed identical target integrals. Section 2
   withdraws that assumption: this gate cannot label all residuals as noise.
6. **Re-baselined hashes,** recorded as a documented event, as in experiment 008.

## Build plan

### A. Measure contract — independent implementation

1. **`src/measure/` and its teaching README.** Implement the scalar types
   for continuous sampling densities, probability masses, and scattering
   coefficients/masses, with compile-only misuse tests. Specify the outcome
   and conditioning context at each producing API. This type-only step
   changes no arithmetic; do not add the withdrawn `afterChoice` helper.
2. **Material contract on the CPU.** Expose the continuous coefficient and
   sampling density, or the identified atom's scattering and probability
   masses. Retain branch diagnostics separately. Implement the four worked
   examples' checks, with the mixed material as a test fixture, plus the
   duplicate, overlap, and termination tests. Keep current material models
   and sampling distributions. Check rounding separately: exposing k = f cos
   and forming a mass ratio can regroup arithmetic that previously canceled
   analytically. Do not promise bit-identical results for this step.
3. **Consumers and parity.** Thread the contract through both reference
   integrators and the endpoint/spectral producers. Preserve WGSL's
   mathematical behavior, and check CPU/GPU agreement for any regrouped
   arithmetic before attributing changes to the later estimator work.
   Update material/domain documentation where its existing “delta means
   weight only” language conflicts with the new contract. Inspectable masses
   may be reconstructed rather than added to hot records. Complete section 1's
   acceptance gate before proceeding to B.

### B. Estimator corrections — status

Section 4's depth-cap correction has been implemented and checked separately.
The former offset-storage implementation sequence is withdrawn; it is not
remaining work or a prerequisite for continuing the mathematical review.
The configurable MIS parameter remains an optional proposed diagnostic.

## Boundaries (named deferrals)

- **Area-measure MIS and typed transcript fields:** with the walk/strategy
  refactor, in the architecture document.
- **Further production materials:** stage 5. Separating atomic scattering
  masses from sampling probabilities is now part of section 1, not deferred.
- **Non-atomic singular laws and general constrained path measures:** their
  mathematical status is acknowledged in section 1; implementations require
  a concrete support and sampling/evaluation contract. No generic singular
  event representation is claimed by the initial continuous/atomic union.
- **Light selection, multiple emitters, and `validateScene`'s enforcement of
  emitter assumptions:** stage 3 (emitters). Specify the endpoint outcome
  space before deciding which selection labels are retained or marginalized.
- **Changing light-tracer camera connections to use spawn origins:** no
  longer implied by a blanket segment rule; assess against the surface target.
- **A WGSL measure module:** when WGSL code needs more than the suffix
  convention.

## Questions for review

1. **The depth cap — resolved for the current estimator.** Keep final-bounce
   NEE and give it weight 1, as implemented and qualified in section 4.
2. **MIS measure.** Solid angle at o for now, keeping the transcript schema
   stable, or move to area measure in this stage?
3. **Representation of the agreed measure contract.** Which context and atom
   identity data are carried and which are reconstructed? Transcript scalars
   can remain unbranded, but their names and schema must retain the semantic
   distinction between continuous coefficients and atomic masses.
