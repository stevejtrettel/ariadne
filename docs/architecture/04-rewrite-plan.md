# 04 — The rewrite: the eventual tree and the staged plan

**Status:** Proposed (2026-07-20, written at the owner's direction
after the handoff; awaiting the owner's read; code through stage 1
authorized by the owner in the same direction). This document
**supersedes doc 02 §2 (the tree) and §16 (the staged in-place
refactor)**, which are retired under the owner's standing directive:
**total rewrite, zero inherited structure, the baseline is empty.**
Doc 02's interface layer (§0–§1, §3–§15, §17) stands as reviewed;
this document changes where things live and how the system is built,
not what the interfaces say. The scene's design is `03-scene.md`.

**The three admissible sources**, per the directive — everything below
is derived from these and nothing else:

1. **The mathematics** — the tower (doc 00 §1), the reviewed
   interfaces (doc 02), the §15 constraints ledger.
2. **The machine** — the device-stamped measurements in
   docs/experiments/ (facts about hardware, not about our code).
3. **The functionality contract** — everything milestone 1 proved
   possible: both tracers on both executions, four scenes, spectral
   transport, same-seed bridges, both microscopes, the parity harness,
   the probe suite, the lab pages.

The first attempt contributes exactly two things, both small. It is a
**frozen reference to glance at, never to copy** — it was hastily coded, so
its worth is only "it produced acceptable images once": a *secondary*
cross-check (§7), never the definition of correct. And it is a **source of
individual verified computations** — an intersector formula, an offset
constant — **re-derived** cleanly into homes chosen from scratch and
cross-checked against it, the numbers crossing over and nothing else. No
file placement, no module boundary, no folder name, and no "it already
exists" argument crosses over. Incumbency is inadmissible in every design
discussion under this plan.

---

## 1. Why eventual-tree-first

Doc 02 §16 planned an in-place refactor, adjudicated partly on "most
of these modules already exist" — incumbency reasoning that measured
the delta against an unexamined baseline, and concealed a structural
hole (the scene had no home; six engine→reference imports violated the
charter's own DAG rule) that seven reviewers missed because no charge
said "audit structure against stated rules." The owner's conclusion,
adopted as method: *a refactor inherits every non-decision silently; a
rewrite forces every placement to be a decision.*

The corrective is to design the tree the *envelope* needs — BDPT, VCM,
MLT, guiding, media, curved propagators, meshes — directly from the
tower and the §15 ledger, and let version 1 be its prefix **by
construction**. Prior-art support, consulted fresh for this decision:
Mitsuba's 13-category plugin taxonomy survived two total rewrites
(0.6 → 2 → 3) while every mechanism around it churned; the Mitsuba 2
paper's stated lesson is that cross-cutting axes must live in the
foundation from day one, because retrofitting them "requires
error-prone and infeasibly intrusive transformation of elementary data
structures, interfaces between components, and their implementations"
(rgl.epfl.ch/publications/NimierDavidVicini2019Mitsuba2). The
interface list is the durable asset; the structure serving it is what
this document lays down once, sized for the envelope.

## 2. The eventual tree

```
src/
  measure/       the density algebra (doc 02 §3); the Measure union
                 grows in place (media, BDPT)
  spectral/      the λ coordinate: hero packet, rotation, CIE (design/04)
  sampling/      primary sample space: axes, addressing, providers,
                 streams, maps (design/01)
  propagator/    Point/Tangent/Germ/Connection (doc 02 §4) + occupants/
                 (euclidean now; curvature-family at M2; numeric later)
  geometry/      shapes, intersection, surface frames (doc 02 §5);
                 meshes/BVH join as occupants
  media/         [media era] σ fields, phase functions (§15 ledger) —
                 reserved, not created until its trigger
  materials/     chart-local scattering, TransportMode live (doc 02 §6)
  endpoints/     symmetric Emitter/Sensor (doc 02 §7)
  scene/         the world description: (T, E), the determinant of
                 the light field (doc 03)
  measurement/   the scene's sibling: sensor + film binding — the
                 W_j side of the pairing I_j = ⟨W_j, L⟩ (doc 03 §1)
  path-record/   the observation vocabulary: records, identity,
                 transcript types (doc 02 §8, re-homed — see §3.2)
  estimator/     walk, mis, contribution, pt, lt (doc 02 §9);
                 [BDPT] techniques/, interpreter, bench — reserved
  reference/     f64 execution: drivers, film, observers (doc 02 §12)
  engine/        f32 wavefront execution: kernels, queues, layouts,
                 packing, films (doc 02 §12)
  instruments/   fork-protocol comparators, microscopes, parity
                 harness, probes — drives BOTH executions
  lab/           the observability pages (compare / microscope /
                 lightscope modes)
```

**DAG rules, lint-enforced as in doc 02 §13:** imports strictly
downward in the listing above; `reference/` and `engine/` never import
each other; `instruments/` and `lab/` sit above both executions and may
drive both; nothing above `propagator/` imports an occupant by name; no
ambient arithmetic outside `propagator/`/`geometry/`; the type-aware
measure rule unchanged. Domain modules that compute carry `.wgsl`
twins under the parity harness.

### 3. The three structural decisions this tree takes

**3.1 The scene is first-class, and the measurement is its separate
sibling** — `scene/` is (T, E), exactly the data that determines the
equilibrium light field; `measurement/` is the sensor + film binding
paired against it by the driver. Argued in doc 03; the
sensors-in-scene position of its first draft was reversed on the
owner's review (2026-07-20): the light field and the measurement are
both first-rate concepts, and they are separate. Neither module
imports the other.

**3.2 The observation vocabulary lives above both executions.** All
six of the POC's DAG violations were one disease: record, identity,
and transcript *types* were homed in `reference/` and the engine
needed them (`scene-pack.ts:24` plus five files importing
`path-data`/`transcript` types). The vocabulary the twins *share* —
`PathIdentity`, `PathRecord`, subpath/connection records, transcript
types, the comparand vocabulary — is precisely what neither execution
can own, so it lives in `path-record/`, above the domain and below
both executions. The *comparators* (fork protocol implementation,
microscopes) legitimately look at both executions at once, so they
live in `instruments/`, above both. Doc 02 §8's "a shared types file
suffices, not a module" was sized against the POC's inventory; the
placement decision (above both executions) is what matters here, and
the file-vs-folder question is left to the code, small side preferred.

**3.3 The flagged name is settled: `estimator/`, not `transport/`.**
The additions-only property below forbids renames after v1, so the
name doc 02 left open must be chosen now. `estimator/` is correct
because the layer's citizens are estimators and the techniques they
combine — "transport" names the physics, which the whole tower serves,
not one layer's contents.

## 4. The additions-only property

**From version 1 forward, every envelope milestone lands as additions
— new modules, new occupants, new files — plus edits behind seams
already named in the §15 ledger. No file moves. No renames. No
re-homings.** This is the property the eventual-tree-first method
buys, and it is checkable: each envelope occupant, placed —

| Occupant | What it adds | What it edits (named seam) |
|---|---|---|
| S³ / curvature family (M2) | `propagator/occupants/curvature-family`, curved scenes | propagator contract members per §15 (Q5, capability, transport) |
| Media | `media/`; `'volume'`/`'length'` measures | measure union (in place); frame contract relaxation; contribution majorant-parameterization — all §15 entries |
| BDPT | `estimator/techniques/`, interpreter + bench | endpoint density members (§7 seam); PathIdentity union; carrier migration |
| Meshes/BVH | `geometry/` occupants; engine traversal kernels | none beyond geometry's occupant registry |
| Guiding | learned-state module behind versioned aux state | `sampleSubpath` direction-sampler parameter (§15) |
| PSSMLT | chain driver in `estimator/`, OverlayProvider use | strategy→film edge interception (§10 seam) |
| VCM | merge technique + kernel densities | `Pdf`-union entry per §14 trigger |

A future finding that genuinely requires a move is not forbidden — it
is a *finding against this document*, argued in a design doc and
revised on purpose, never performed silently.

## 5. The executions and the measured decisions

Both executions are rebuilt from empty against the same interfaces.
What carries forward from the POC's era is **evidence, not code**:
every device-stamped measurement keeps its authority — wavefront R1
fused decomposition (exp 001), 64 B AoS hot record (exp 002, design/05
layout), indirect dispatch (exp 000), the P7 fixed-point film at 2¹⁶
with per-wave resolve (exp 009), the robust-offset formula set
(exp 008: stable quadratic + reprojection, Wächter–Binder f32-specified
offset, barycentric hit points, re-intersection reconstruction), the
f32-specified decision-input policy and ulp bounds (exp 003, design/06),
and the fork protocol semantics (design/06–07). The engine's kernels
assemble shared decision math from `estimator/`'s WGSL twin so the
POC's four-copy BSDF branch cannot re-form (one-writer rule at the
level the accretion audit flagged — that audit item is retired by
construction). The reference stays the deliberately naive f64
executable definition of the math; when the twins disagree it is
presumed right.

**The first attempt is a frozen reference, not an first attempt:** it moves
wholesale to `first-attempt/` in one mechanical commit (path fixes only,
zero edits), stays frozen and fully green, and remains *a* working renderer
until its successor passes on first-principles grounds — "the CPU renderer
is always whole" satisfied the honest way, no half-migrated hybrid ever
exists. It is deleted in one commit at the end. Its code may be imported by
**tests only**, and only for the *secondary* cross-check of §7; production
`src/` never imports it. It holds no authority over correctness — that
belongs to first principles and to the microscope between our own two
runtimes (the f64 reference and the f32 engine).

## 6. Seed compatibility: a binding constraint (owner-approved)

**The new system keeps a bit-exact sampling contract:** pcg4d over
(pixel scramble, sample index, axis), top-24-bit value construction,
semantic axis addressing with BOUNCE_STRIDE = 16 (design/01 — durable
mathematics, re-derived with citation). Its purpose is **our own twins**:
given the same seed, the f64 reference runtime and the f32 engine runtime
trace **the same paths**, so the microscope compares them per-decision —
the strongest instrument the project owns, and the reason statistical
"GPU-converges-to-reference" image tests were rejected as a regression
(doc 01, Rejected 2 — "we own a microscope; the proposal offers a
telescope"). A bonus falls out: because the first attempt implemented the
same contract, the same seed lets us cross-check *it* per-path too — a
convenience at stages 3–4, before the engine runtime exists, and never the
reason the contract is kept.

## 7. The staged plan

Rewrite staged by **functionality**, on a long-lived branch off main,
merged only at the final gate. Every stage: design details argued in a
doc before code where a decision is not already covered by docs 00–04
and design/01–09; CPU-first for new mathematics; instruments land
*with* their stage, not at the end. Stage gates are cumulative — a
stage is done when its gate and all prior gates are green.

**What a gate *is* in this plan.** Correctness rests on first principles,
not on matching the first attempt. The primary gate at every stage is the
**referee battery** (below) — samplers checked by χ² against their declared
densities, energy conservation, reciprocity, pdf normalization, analytic
witnesses, cross-estimator convergence — each confirming the code against
mathematics that cannot be wrong. Matching the first attempt is a
**secondary cross-check** ("it seemed to work"): a disagreement beyond ULP
noise is a *finding*, adjudicated by the math, never an automatic loss to
the old code. The strongest *instrument* is the microscope between our two
runtimes (stage 5 on).

- **Stage 0 — the move.** `src/` → `first-attempt/`, mechanical, verified:
  92 tests green, all pages functional. Then `src/` is empty.
- **Stage 1 — foundations.** `measure/`, `spectral/`, `sampling/`.
  Gate: sampling generator bit-identical to the first attempt's (the §6
  constraint, tested value-by-value); spectral parity against first attempt
  tables at exp-003 tiers; measure algebra property tests.
- **Stage 2 — the world.** `propagator/` (euclidean occupant, exp-008
  formulas quarried with citation), `geometry/`, `materials/` (diffuse,
  mirror, dielectric — TransportMode live with its η² branch and the
  atypical-path witness test per doc 02 §6), `endpoints/`, `scene/`
  (the four scenes rebuilt from `data/`). Built in the **split offset
  shape** (owner-adjudicated 2026-07-20, doc 02 §4/§5 amendments):
  intersectors declare `positionError`, the euclidean occupant owns
  `displace`, the one spawn site composes — the verified W-B
  arithmetic redistributed along ownership lines, the first-attempt
  cross-check unchanged; the ErrorBound currency gets its argued paragraph
  in this stage's design doc before the code. Gate: unit + χ² suites and
  analytic witnesses (primary); per-function parity vs the first attempt
  where twinned (secondary cross-check).
- **Stage 3 — reference first light.** `measurement/` (sensor + film
  binding, doc 03 §1), `path-record/`, `estimator/` (walk, mis,
  contribution, pt), `reference/` driver + film, transcript
  observers. **Gate (first principles): energy conservation, the
  single-integrand identity, and image convergence on all four scenes;
  plus, as the seed-compat cross-check, per-path transcript agreement with
  the first attempt — a finding if it disagrees, not a loss.**
- **Stage 4 — reference light tracer.** `lt.ts`, splat math, A_film
  bookkeeping. Gate: per-path agreement with first attempt LT; the LT/PT
  equality gate on `cornell-blocks`.
- **Stage 5 — engine path tracer.** Wavefront R1 per the measured
  decisions; `estimator/`'s WGSL assembled into fused kernels; parity
  mirrors; fork-protocol comparators + path microscope in
  `instruments/`. Gate: same-seed bridges at the exp-008 tiers
  (7e-7-class); microscope reproduces its POC-era findings.
- **Stage 6 — engine light tracer.** Light wavefront + P7 fixed-point
  film; lightscope. Gate: LT bridges at exp-009 tiers; mass
  conservation; GPU film bit-reproducible across runs.
- **Stage 7 — acceptance and deletion.** The full matrix: every scene
  × estimator × execution against the first attempt within stated tolerances;
  test coverage re-derived to at least POC scope (coverage re-derived,
  not files copied); lab pages complete. Then: first attempt deleted in one
  commit, branch merged to main, and the milestone-status memory of
  this plan closed out.

**The referee tier — the primary correctness gate** (owner-adjudicated
2026-07-20; elevated to primary 2026-07-20): `npm run verify` — slow,
statistical, mathematical referee tests, CPU f64, minutes-are-fine: χ² of samplers against
their declared densities, pdf normalization, energy conservation
(white furnace across atoms + smooth part together), reciprocity.
Standing obligation from stage 2 onward: **no sampler or density
lands without its referee landing beside it** — same rank as the
parity twins. Run per-module on change; full battery at stage gates.

Bit-identical images are expected **nowhere** across the rewrite
(arithmetic order legitimately differs); the gates above are the
design/06 tiers — bit-exact where f32-specified, tolerance elsewhere,
structural always — plus the per-path fork protocol. Where a stage's
numbers land outside a gate, the stage stops and the divergence is
dissected with the microscope before any tolerance moves; a tolerance
revision is a documented re-baseline with its mechanism (the design/08
pattern), never a quiet widening.

## 8. Review posture

The lesson of the missed scene hole, adopted as standing method: review
fleets answer only the questions they are charged with, so **the charge
list is itself a design surface.** Every future round on this plan's
artifacts includes at minimum: (a) *audit structure against stated
rules* — check the tree against its own DAG and placement claims, check
every functionality-contract item has a home, check every §15 entry has
a seam; (b) *incumbency detection* — flag any argument that reduces to
"it already exists today," which is inadmissible; (c) the envelope
paper-ports replayed against the *tree* (does each occupant land
additions-only?), not only against the interfaces. The remaining gate
on this document and doc 03 is the owner's read, under doc 02 §17's
stopping rule applied to structure: begin the next stage when the read
produces no finding that changes a placement or a gate.

## Boundaries

This document does not: reopen doc 02's interface layer (it builds on
it); finalize the propagator contract (M2's job, §15's shapes); design
the scene's contents beyond doc 03; build `media/`, `estimator/
techniques/`, or any reserved module before its trigger; promise
performance parity with the POC at any intermediate stage (the first attempt
stays available for real work throughout); or choose engine kernel
fusion beyond carrying the measured R1 verdict, which remains subject
to re-measurement per the evidence-tier rule when workloads change.
