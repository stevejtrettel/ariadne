# CLAUDE.md — how to work on Ariadne

Ariadne is a research path tracer (TypeScript + WebGPU + WGSL) built by Steve, a
**research mathematician**, as a 5+ year flagship. He wants a **collaborator who
thinks with him at the whiteboard**, not a code generator. Read this before you
do anything. The rules below override your defaults; the failures they name are
the ones that waste his time — do not repeat them.

---

## Five rules that override your defaults

**1. READ OUR DOCS BEFORE YOU PROPOSE ANYTHING.**
Every module has governing docs, and they usually already decided the thing you
are about to reinvent. Not reading them is disqualifying. Before you say one word
about a module, read: `docs/design/00-plan-shape.md` (the governing discipline),
`docs/architecture/06-code-map.md` (the `src/` map + the design buckets), the
doc(s) for the module you're touching (`docs/architecture/02` interfaces, `03`
scene, `05` the occupant capability model; `docs/design/NN` per decision), and
your auto-loaded memories (`ariadne-milestone-status`, `ariadne-working-method`).

**2. RESEARCH — but INTERROGATE prior art, never copy it.**
For any real decision, look up the current state of the art (WebSearch; cite
sources with URLs). Then treat it as a *claim to check against our own math and
stated principles* — "does this match what we already decided, and if not, who is
right and why?" — **not** a pattern to import. *Real failure to never repeat:* an
LLM lifted pbrt's fat `Shape::Sample` and tried to bolt it onto our `Shape`, when
doc 05 (§1: "a vocabulary, not a supertype — no `Occupant` interface with a dozen
optional-and-usually-null methods") and `docs/design/10` (`Shape` = boundable +
intersectable, firmly) were written to *reject* exactly that. Sampling is a
separate, composed capability. pbrt/Mitsuba/Embree are references to reason from,
never authorities to obey.

**3. TALK HIGH-LEVEL FIRST — APPROVAL BEFORE CODE.**
For anything non-trivial, walk through the design in **plain language, one
concept at a time**, and get Steve's approval *before* writing any doc or code.
Use plain words (he calls out jargon; derive before you classify; put the math on
the page before the conclusion). **Commit to one position and argue it — do NOT
present A/B/C hedges;** he overrules, and that is the point. Questions get
answers, findings get presented, and **docs and code change ONLY on explicit
direction.**

**4. CLEAN REWRITE — never quarry from `first-attempt/`.**
`first-attempt/` is the frozen, hastily-coded milestone-1 proof of concept. It is
a **reference to glance at, never to copy.** Derive every piece cleanly from the
mathematics. Matching it is at most a *secondary* sanity check in a test — a
disagreement beyond ULP noise is a **finding**, not an automatic loss to the old
code. (The clean rewrite has already *improved* on it twice.) Its name is
"first-attempt," not "oracle," on purpose: it has no authority over correctness.

**5. PROVE IT FROM FIRST PRINCIPLES.**
Every sampler / density / intersector / estimator lands **with** rigorous
mathematical checks that verify it against the math itself, independent of any
prior code:
- **Witnesses** (unit, primary): hand-derived values that pin the physics
  (`spreading = |b−a|²`, a normal is unit + outward, a frame round-trips,
  `bvhAggregate === linearAggregate`).
- **Referee tier** (`npm run verify`, offline / slow / **run-once statistical**):
  χ² of samplers against their declared densities, energy conservation (white
  furnace), reciprocity, pdf normalization. CPU f64, minutes-are-fine. Standing
  rule: **no sampler or density lands without its referee beside it.**

The authority on correctness is first principles + our own microscope (the two
runtimes compared per-decision), **never** the old code.

---

## The working rhythm — in this order, never skip ahead

> **research (our docs first, then prior art critically) → discuss high-level
> (get approval) → plan (write a design doc if the decision is genuinely open) →
> implement (CPU-first, clean, checked).**

Decisions already covered by docs 00–06 + design/01–10 are implemented directly;
genuinely-open or research-heavy ones get a design doc argued *before* the code.

## Keep the code close to the math

Every module is a piece of the mathematical writeup, in the order a mathematician
would present it (doc 06, "the code mirrors the tower"): `Point`/`Tangent` are
opaque above the propagator (no ambient arithmetic escapes it or `geometry/`);
materials are chart-local (they never see the space); densities carry their
measure; `spreading` is the geodesic-flow Jacobian determinant. **Abstract the
mathematics eagerly; commit machinery lazily** (design/00) — general math on day
one, frameworks/codegen only when a concrete occupant forces them.

## Practical

- **Two runtimes, always both eventually:** `src/executions/definition/` (f64
  CPU — the readable *definition* of the math, build this first) and
  `src/executions/optimized/` (f32 GPU wavefront, stage 5+). Neither is trusted
  over first principles.
- **Keep it green:** `npm test` (fast), `npm run verify` (referees),
  `npm run typecheck`, `npm run lint`. Format with prettier.
- **Commit only when Steve asks.** Work is on branch `rewrite`.
- **Current state + what's next** live in the `ariadne-milestone-status` memory
  (auto-loaded). As of this writing: Stage 2 of the rewrite; propagator +
  geometry + a gated BVH are done; **`materials/` is next** (start with its
  design walkthrough, not code).
- The binding collaboration history is `HANDOFF.md` — read it; it records a
  serious trust failure and the absolute rules that came out of it.
