# The GLSL tracer — experience evidence from the predecessor

Lessons mined from `~/Code/pathtracerGLSL` (2026-07-20, two deep code
reads: transport core + media, and the self-audit corpus), consulted
for the architecture charter (docs/architecture/02) and its refactor
stages. **Standing rule unchanged: the predecessor is experience
evidence and capability context, never design authority** — everything
here earns its place as an observed outcome, not an instruction. The
predecessor is substantial (component system, shader compiler,
heterogeneous media, equiangular sampling, 1000+ tests, a witness
harness) and its own audits are unusually honest — which is what makes
its outcomes usable as data.

## Validations (Ariadne choices independently confirmed by its history)

- **"Pin the math-side contracts; let host orchestration churn."** Its
  distilled cross-era lesson, verbatim: *"GLSL-level contracts aged
  well across every rewrite; TypeScript-side orchestration churned
  every time."* Two entire architectural eras died of *orchestration
  knowledge stored in per-module data* ("the archive's grave") — the
  exact failure doc 02's refusals (no composition in data, no
  frameworks) exist to prevent. Its successful era 3 was deliberately
  hardcoded shaders that locked the engine contract before any codegen
  — the same shape as Ariadne's cat-not-codegen plan.
- **The twin + replay investment attacks its residual bug class.** Bugs
  its statistical nets missed (RNG ≥ 1.0 poisoning pixels only in long
  renders, tile RNG stream replay, silent estimator wrongness from an
  unvalidated weight) were found by batch *reading* — and are exactly
  the per-path, per-seed class a same-seed f64 bridge catches at first
  divergence. It independently converged on micro-twinning ("bake ≡
  ship: one shared function, never two copies of the math") everywhere
  CPU and GPU computed the same number; it never twinned transport.
- **Chart-local scattering is the enforcement form of its
  `ambient_dot` convention.** The convention ("the metric is paid
  exactly once, at the world↔frame crossing") held only via documented
  exemption headers plus recurring audits — and one leak was
  *interface-forced*: the phase-function signature carried no `Point`,
  so the metric seam was unfollowable there. Lesson absorbed by
  Ariadne's design: interfaces carry the arguments their curved-space
  form needs on day one; ambient opacity is a type boundary, not a
  grep.
- **Its `Ray` evolution re-derived the germ.** It tried the search
  interval on the ray, found it "conflated three roles" (identity /
  query bound / running nearest), and ended at *pure geodesic seed =
  (origin, direction)* — Ariadne's `Germ` by independent collision,
  with the general lesson: when a struct field means three things
  depending on caller, split it by owner.
- **Its T1 "deferred scoring" record is `MisState`.** BSDF sampling
  cannot score where it samples (the emitter is discovered a bounce
  later), so `prev_bsdf_pdf` / `prev_was_delta` is named carried state
  with *one writer and two settle sites* — the wavefront-native shape,
  arrived at from the megakernel side.
- **Its strategy taxonomy is the certificate line.** Scene /
  measurement / estimator / view, with the dividing rule "measurement
  fields carry all the bias, estimator fields carry all the variance,
  by contract" and the same canonical pair (roulette vs maxBounces).
  Two operational corollaries Ariadne should inherit when the bench
  arrives: **reset discipline is a theorem** (measurement-field changes
  mid-accumulation mix samples of different integrals → mandatory
  reset) and **live-tunability is derivable** (estimator knobs are
  provably safe as runtime uniforms).
- **Adversarial paper traces before implementation** caught its two
  worst design errors at zero code cost — the same method as the S³
  pressure test and the occupant paper-ports, validated on an
  independent system.
- **Where its loop strained is where Ariadne's propagator seam cuts.**
  Media arrived as an interjection bolted onto a surface-shaped walk
  (`bounce--` for null crossings, NEE site relocation for equiangular,
  a *second divergent copy* of the segment walk for shadow rays) —
  precisely the strain the propagator-owns-segments + one-event-
  vocabulary design removes. And the moment two measures met in one
  MIS heuristic (mis × equiangular: solid angle vs per-arc-length),
  it had no way to express the comparison and *Validator-rejected the
  combination* — the wall measure-branded densities exist to pass
  through.

## Style rules adopted for the refactor stages

1. **The walk reads as the estimator's table of contents.** Its ~50-line
   generated loop enumerates every estimator term by name
   (`score_miss`, `score_emitter_hit`, `light_sample_direct`,
   `sample_continuation`, `roulette`); the math lives in named
   functions, the policy in tiny bodies, and a reviewer audits the
   estimator from the walk alone. Ariadne's `pt.ts`/`lt.ts`
   compositions and the fused kernels hold themselves to this.
2. **One writer.** When two code sites must agree numerically, they
   call one function — never "must match" comments. (Its MIS carried
   state has one writer; its selection CDF has "THE one builder +
   reader," replacing three prefix-sums that agreed by hand; its
   worst-class bug was the plan-time/live-path split of the same math.)
3. **Sample and its density must not be able to desync.** Its pdf
   mirrors are hand-maintained "byte-match" conventions restated at
   every level — and one file avoids the class entirely by *deriving*
   pdf from eval. Where derivation is possible, derive; where not, the
   sampler and its density are adjacent in one file with the χ²
   consistency test as the net.
4. **Declared failure polarity.** Every budget and capability lookup
   states which way it fails when exhausted or missed, chosen so the
   failure is *visible* (noise, wasted work) rather than silent
   (missing light). Its unknown-model-defaults-to-delta bug is the
   cautionary instance.
5. **Dead samples return pdf = 0** — never (pdf = 1, value = 0):
   "harmless for NEE, poison for MIS."
6. **Declared-exemption headers** for code that legitimately stays
   per-space (closed-form samplers, analytic intersectors): every raw
   Euclidean operation on a physical quantity is either wrong or
   carries a header saying why it is exempt — making greps decisive.
7. **Transcribe-with-deviations.** Literature imports name the
   normative source (paper, equation numbers), the cross-check, and a
   numbered deviations table where each deviation is declared inert —
   the file is auditable line-by-line against its paper.
8. **No defensive fallbacks in dispatch.** Its CDF fallthrough arm
   silently absorbed fp edge cases and masked an uninitialized-struct
   bug; the final arm is unconditional.
9. **Stale comments are live hazards.** Its audit found a comment still
   describing a *rejected* design whose re-adoption would reintroduce
   double-counting. Comments about rejected alternatives get rewritten,
   not left; doc claims pair with an enforcement mechanism or drift.
10. **Every specialization branch needs a scene that summons it** — its
    one code path no test imported was, in fact, broken.
11. **Names: decide identity vs provenance per name space on day one** —
    its material names became accidentally load-bearing (record-key
    sort → dispatch order → bytes → witness digests).
12. **The findings ledger as durable state**: dated, severity-ranked,
    disposition-tracked review documents with statuses written back in
    place — "later passes are planned FROM this ledger; do not
    re-derive." (Already Ariadne's review-round practice; now with
    independent evidence.)

## War-story interface rules (mechanism → rule)

- **A shadow ray is defined by its destination, not a distance.** Its
  segment walker decremented a scalar and re-spawned +ε per null
  crossing; the drift exceeded the light margin after two crossings and
  the area light's own surface occluded its shadow rays — NEE silently
  dark through every bounded medium while the emissive-hit strategy
  stayed correct (detected as cross-strategy divergence). Each segment
  re-derives its bound against the fixed target point.
- **Bounds derived from data are recomputed by the code path that moves
  the data.** Its driven-parameter majorant went stale against a live
  slider → negative null-collision coefficients. Majorants are derived
  values of the authoritative field, one resolver, never independently
  authored.
- **Invariants that cancel on typical paths need a witness on an
  atypical path.** Omitting η² "looks fine" because it telescopes on
  enter/exit pairs — until a path terminates inside the medium. Its
  named-value witness (F-ETA 0.554 vs 0.980) is the model for
  Ariadne's stage-3 η² test: assert the formula on an
  emitter-in-glass/camera-in-medium configuration, not only the
  telescoping scene.
- **Two-sided boundary events need `region_from` / `region_to` /
  `region_owner` as three named fields** — emission keyed on the wrong
  one leaked light at exits, and a single "material at hit" field
  cannot even state the fix.
- **Convention conventions get sign-pinned.** Its HG file carries a
  do-NOT-"fix" warning because pbrt's +2gc convention vs the
  literature's −2gc means a well-intentioned correction desyncs eval
  from sample.

## Verification lessons

- **A twin proves two implementations agree; it does not prove the
  estimator is right.** Its highest-yield net was **cross-strategy
  convergence** — several estimators of one integral, converged images
  compared with a bias gate (Δ frame-mean) plus a noise-normalized χ².
  Ariadne's LT/PT equality gate is the first member of this family;
  the family should grow deliberately (it is "the one mechanism that
  scales with the product of configuration axes"), alongside
  derived-value witnesses (named numbers with hand-derived expected
  values) on atypical paths.
- **The silent-failure class dominates**: valid input dropped without
  diagnostics, predicates spelled N times drifting independently,
  doors "finished at runtime but not in the types." Its bugs were
  found by reading, in batches. Ariadne's mitigations are structural
  (types, lint-enforced DAG, the twin) — but the recurring adversarial
  audit is a practice to keep, not a stopgap the tooling retires.
