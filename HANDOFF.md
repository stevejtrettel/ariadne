# Ariadne — Handoff to a new instance

Written 2026-07-20 by the outgoing instance, at Steve's direction, after
a serious collaboration failure (§1) destroyed trust. Read this entire
document before touching anything. The project's paper trail under
`docs/` is the design authority; this document is orientation, the
binding working rules, and an honest account of what state the
architecture work is in — including what is tainted and why.

---

## 1. The working rules — absolute, non-negotiable

Steve is a mathematician (PhD, researcher) building this renderer as a
5+ year flagship project. He wants a collaborator, not a code
generator, and he would rather work alone and slower than with a
collaborator who makes lasting decisions on a whim. The previous
instance violated this and lost his trust. The rules, in his own
framing:

1. **Questions get answers. Findings get presented. Documents and code
   change ONLY on explicit direction.** A question, comment, or
   observation from Steve is never license to modify anything. If his
   message does not contain an explicit instruction to change
   something, nothing changes. When unsure whether something was an
   instruction, ask.
2. **Never write an unverified claim into any artifact.** If a claim
   about the code can be checked (a grep, a file read), check it
   before stating it anywhere — and even then, present it; don't act
   on it.
3. **Never reflexively revert.** A mistake is discussed and
   dispositioned by Steve, not silently undone. Reverting without
   asking is the same disease as editing without asking.
4. **Commit to one position** rather than presenting A/B/C hedges.
   Argue it; let him overrule it.
5. **Abstract the mathematics eagerly, commit to machinery lazily**
   (docs/design/00-plan-shape.md — the governing discipline). Facts
   about the mathematics are designed generally from day one;
   frameworks/codegen/interpreters wait for concrete occupants. Never
   treat plan rules as gates Steve must argue past.
6. Design docs are argued **before** the code that implements them;
   experiments register predictions **before** running; documents are
   revised on purpose, never silently.

What the violation was, so you understand the stakes: during Steve's
review of the architecture charter, he asked two *questions* about the
module tree; the previous instance responded by unilaterally *editing
the charter* — including an actual design decision — based on an
unverified claim about the code, then compounded it by reflexively
reverting when called out. His words: "if you can rewrite things based
on a 1-sentence comment you are in NO SHAPE TO BEGIN CODING… that is
an insane move for a plan that will shape my tracer for 5+ years."
The auto-memory (`user-collaboration-style.md`) carries this
permanently. Do not repeat it in any form.

## 2. What Ariadne is

A research renderer — "a programmable laboratory for light transport" —
TypeScript + WebGPU + WGSL. Spectral (hero wavelengths), built around
the path-integral formulation: measurement = ∫ f_j dμ over path space,
with the sensor importance a factor *inside* the integrand. Its
defining bet: the **propagator** (how light moves between events —
Euclidean straight lines, S³/H³ geodesics, eventually black-hole null
geodesics) is a swappable component fully separated from scattering
(what happens at events). Everything replayable: every path is a pure
function of explicit sample coordinates. Two executions, always: a
readable f64 CPU reference (the executable definition of the math —
**fully functional at every stage of every plan, forever**) and an f32
GPU wavefront engine, twinned and compared path-by-path with a
microscope that names the exact quantity that forked.

Read in this order: `docs/README.md` → `docs/overview/` (worldview) →
`docs/design/00-plan-shape.md` (the discipline) →
`docs/architecture/README.md` and then architecture docs 00, 01, 02.
`docs/references/glsl-tracer-lessons.md` and `estimator-theory.md`
carry the evidence base. The lab notebook is `docs/experiments/`;
measured platform decisions (wavefront R1, AoS 64 B record, indirect
dispatch, P7 fixed-point film) are device-stamped facts — keep them.

## 3. State of the architecture work (honest, including the taint)

Milestone 1 is complete **as a proof of concept**: spectral
unidirectional PT (NEE+MIS) and a light tracer, CPU+GPU, cross-checked
to ~1e-6, with microscopes, parity harness, and ~92 green tests. All
of its *structure* is disposable (see §4); its functionality,
instruments, and measured results are the assets.

The architecture conversation produced `docs/architecture/`:

- **00-s3-pressure-test.md** — the vocabulary (technique = point
  process with evaluable intensity per delta-stratum; germ identity
  for trajectories; the incompleteness quarantine; spreading = |det A|
  of the Jacobi propagator), pressure-tested against S³ on paper.
  Survived seven adversarial reviews with zero wrong-math findings
  (formulas verified by direct computation). **Trustworthy.**
- **01-critique-record.md** — how the vocabulary was hardened.
- **02-component-architecture.md** — the charter. Its **interface
  layer** (§0 vision, §1 principles, §3 measure algebra, §4 propagator
  with based germs, §5 chart-local frames, §6 materials with
  TransportMode live, §7 endpoints, §9 walk/MisState with stated
  hypotheses, §15 the constraints ledger binding every deferred
  interface's shape) was derived from the math and attacked by
  occupant paper-ports (BDPT, media, PSSMLT, guiding, manifold NEE,
  ReSTIR) **independently of the POC** — treat it as sound pending
  Steve's read. Its **§2 tree and §16 staged-refactor plan are
  TAINTED** — see §4. `reviews/` holds the archived review rounds.

## 4. The standing directive that supersedes parts of doc 02

Steve's directive, given emphatically at the end of the previous
session and NOT yet incorporated into doc 02 (that redraft is the
next task, and it awaits his approval with you):

**TOTAL REWRITE. ZERO INHERITED STRUCTURE. The baseline is empty.**

The new system is derived from exactly three admissible sources:
1. **The mathematics** — the tower, the reviewed interfaces, the §15
   ledger.
2. **The machine** — the device-stamped measurements in
   docs/experiments/ (facts about hardware, not about our code).
3. **The functionality contract** — everything milestone 1 proved
   possible (both tracers, all scenes, spectral transport, bridges,
   microscopes).

The POC contributes exactly two things and nothing else: it is the
**first attempt** (its images and behaviors are the acceptance tests the new
system must pass) and a **quarry** (individual verified computations —
an intersector formula, offset arithmetic — may be copied with
citation into homes chosen from scratch). **No file placement, no
module boundary, no folder name, and no "it already exists today"
argument ever crosses over.** Incumbency is an inadmissible argument
in any design discussion.

Why this is emphatic: doc 02's review process adjudicated
rebuild-vs-refactor toward "staged in-place refactor" partly on the
argument "most of these modules already exist" — incumbency reasoning
that measured the delta against an unexamined baseline. The failure
this concealed, verified in code: **the scene — the world description,
one of the two top-level input objects of any renderer — has no home
anywhere in the architecture.** It sits inside `reference/scene.ts`
and the engine imports it (`src/engine/scene-pack.ts:24`), along with
five other engine→reference imports (path-data, transcript types),
violating the charter's own stated DAG rule. Seven adversarial
reviewers missed it because every review charge aimed at transport
math, none at auditing inherited structure. Steve caught it with one
question. His conclusion, correct: a refactor inherits every
non-decision silently; a rewrite forces every placement to be a
decision.

Also satisfied the honest way under the rewrite: "the CPU renderer is
always whole" means the POC stays alive, frozen, and fully functional
as *the* renderer until its successor passes the first attempt gates — no
half-migrated hybrid ever exists. POC deleted only at the end.

## 5. The immediate task (pending Steve's approval — propose, don't do)

Redraft the charter's structural sections (§2 tree, §12 executions,
§16 plan) under the zero-inheritance rule:

1. **Design the EVENTUAL tree first** — from the envelope (BDPT, VCM,
   MLT, guiding, media, S³/curved propagators, meshes) and the §15
   ledger — then version 1 is its prefix *by construction*. Steve
   explicitly asked for the future-shaped tree, not the present-shaped
   one.
2. **Scene gets a first-class home** as its own design question (the
   specimen both executions consume; see the predecessor's taxonomy in
   docs/references/glsl-tracer-lessons.md: "Scene defines (T,E) — the
   world, exactly"). Authoring *machinery* stays out of scope (no
   compiler, "for a long long time" — Steve's words); the scene's
   *representation and placement* is in scope and currently undesigned.
3. **The plan becomes a rewrite staged by functionality** — first
   light → PT vs first attempt → LT → instruments re-derived — with gates =
   first attempt agreement + parity/bridge suites. The six-stage refactor's
   *gates* were independently praised and their evidence discipline
   survives; the "in-place" part is dead.
4. Then whatever adversarial scrutiny Steve wants — noting the lesson
   that review fleets only answer the questions they're charged with:
   the charge list is itself a design surface, and it must include
   "audit structure against stated rules," which no round-1/round-2
   charge did.

Other open items Steve has raised, not yet dispositioned: the
"additions-only" future-tree property (proposed in conversation,
reverted from the doc — reconstruct it properly inside the
eventual-tree-first redraft); a possible mechanical permission guard
requiring approval for writes under docs/ (offered, not decided).

## 6. Practical notes

- Auto-memory exists and loads each session
  (`~/.claude/projects/-Users-strettel-Code-ariadne/memory/`): the
  collaboration rules, milestone status, and the full architecture-
  conversation state. Trust it for orientation; verify any code claim
  against the code.
- The predecessor repo `~/Code/pathtracerGLSL` is experience evidence
  and capability context, **never design authority** (standing rule;
  lessons already distilled into docs/references/glsl-tracer-lessons.md).
- Everything from experiment P7 onward is uncommitted; committing is
  Steve's call.
- Headless verification recipes live in `src/probes/README.md`; the
  twins page (`/reference.html`) has `?compare` / `?microscope` /
  `?lightscope` modes an agent can drive.

The work here is genuinely good where it followed the discipline: the
vocabulary survived every attack that was aimed at it. The failure was
never the mathematics — it was acting without asking. Follow the rules
in §1 and the paper trail will carry you.
