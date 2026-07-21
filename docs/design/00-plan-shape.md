# 00 — Plan Shape

**Status:** Accepted (conversation of 2026-07-16)

This document fixes how Ariadne gets built: the governing discipline, the milestone
sequence, and the standing role of the CPU reference. It is the plan the overview docs
said would come later and live elsewhere. Where this document and a tempting shortcut
disagree, this document wins until it is revised on purpose.

## The governing discipline: abstract the mathematics eagerly, commit to machinery lazily

An earlier draft of this document said "abstractions are extracted, not designed." The
owner pushed back, correctly: a mathematician thinks at the abstract level whenever the
abstraction is clear, and a discipline that forbids that is fighting the project's
greatest strength. The fix is to stop conflating two kinds of abstraction that have
opposite economics:

**Mathematical abstraction** — the general definition, the right vocabulary, an
interface whose shape is dictated by settled mathematics. A density carries its
measure; a propagator's point-to-point connection is set-valued; a transport value is a
function on wavelengths of which RGB is a degenerate case. These are _discovered_
structure, not invented; they cost a type signature and a paragraph; and getting them
general from day one is precisely how the invariants get preserved. **Design these at
the abstract level immediately, whenever the mathematics is clear.**

**Machinery abstraction** — codegen, schema systems, variant frameworks, module graphs,
extra layers of indirection in hot code. These are _guesses about future code shape_,
they are expensive to build and to unwind, and they are where ambitious renderers go to
die. **These wait for pressure from a concrete occupant — built, or sketched on paper
in real detail.**

The test when a case is unclear: is the proposed generality a _fact about the
mathematics_ (abstract it now) or a _bet about future code_ (defer it)? The propagator
illustrates both halves at once: the mathematical concept — exponential map, metric,
set-valued connection with Jacobians — is abstracted from day one and everything is
written in its vocabulary. What waits for the second occupant (milestone 2) is only
what the math underdetermines: the code contract's error reporting, GPU representation,
and division of labor.

**Prior art is consulted per decision, continuously.** Every numbered decision document
includes a prior-art section: what the state-of-the-art tracers (PBRT-v4, Mitsuba 3,
Cycles, and the research literature) actually do for _this specific question_, read from
sources at the time the decision is taken — not recalled from a one-time survey. The
overview prior-art document set the reading lens (borrow only what survives WebGPU's
constraints and non-Euclidean propagation); this rule makes the reading a standing
habit. Divergence from unanimous prior art is allowed but must be argued in the
decision doc. Sources that prove useful are recorded in `docs/references/` (one annotated
file per topic), and **any implementation copied or adapted from an external source is
cited at the site** — a comment with the source URL, author, and license where
relevant — in addition to its `docs/references/` entry.

**Empirical measurement is part of authoring, not an afterthought** (owner-pinned,
2026-07-17, after milestone 0). Performance-relevant representational decisions are
made against measured numbers on real hardware, not folklore — and the measurement
follows the discipline milestone 0 established: every probe carries a **CPU first attempt**
for correctness (plausible timings from silently no-oped GPU work fooled us once;
only the oracles caught it), GPU error surfacing stays on, results are recorded
**device-stamped in the decision doc** they feed, and conclusions cite curve shapes
and ratios rather than absolute milliseconds. Measurements have a shelf life:
a number taken on a synthetic workload is re-taken when the workload becomes real
(P5's megakernel-vs-wavefront verdict is explicitly scheduled for re-measurement
once real materials, termination, and register budgets exist). And measurements
carry an **evidence tier** (owner-pinned, 2026-07-17): synthetic-probe results set
defaults and rank hypotheses but never permanently reject a technique — "rejected"
is a verdict only a real-workload measurement can issue, and even then only until
conditions change. Experiments are recorded in `docs/experiments/` — one numbered
lab-notebook entry per experiment, with the prediction written down **before** the
run so the prediction audit is honest (template in `experiments/README.md`). The
probe harness (`src/probes/harness/`) is maintained as first-class infrastructure
for all of this.

Consequences, stated as rules:

- **The first tracer is hand-written WGSL.** Plain, readable shader files, authored and
  reviewed like any other source. No shader generation, no module graph, no variant
  keys. The generator, when it comes, is extracted from a working system and can be
  validated against it (the emitted code should initially reproduce what the hand
  version did).
- **One early exception:** a minimal record-layout utility that keeps TypeScript byte
  offsets and WGSL struct declarations in agreement. Hand-syncing offsets is an
  error-prone chore from day one, not speculative infrastructure. The utility does
  layout only — no queue codegen, no variants.
- **The propagator is abstracted mathematically from day one; its code contract is
  finalized against a second occupant.** All segment operations — tracing, origin
  offset for self-intersection escape, metric inner products, point-to-point
  connection — pass through a single module boundary and are written in the general
  vocabulary (the Euclidean tracer never says "subtract the points" where the math says
  "connect"). What milestone 2 forces is the parts of the contract the mathematics
  underdetermines, not the concept.
- **Invariants are held from the start even while representations stay provisional.**
  The three that are cheap now and brutal to retrofit:
  1. **Replayable sampling** — every stochastic decision is a pure function of an
     explicit sample coordinate. (This is also most of the algorithmic prerequisite for
     primary-sample-space Metropolis.)
  2. **Density with measure, deltas categorical** — every sampled operation reports its
     pdf and the measure it lives in; delta events are marked, never given fictional
     continuous densities.
  3. **Throughput and pdf kept separate** — never only pdf-divided throughput.
- **Recoverability, not residency.** An invariant obliges the system to be able to
  _reconstruct_ a quantity (e.g. reverse pdfs via material evaluation plus replay), not
  to carry it in hot state. Hot records stay lean; the fat path is rebuilt on demand.

**Who these rules bind, and what they actually forbid.** The discipline above is a
default aimed at the builder's own speculative instincts — the tendency to erect
frameworks before there is anything to frame. It is not a gate the owner must argue
past, and it must never be read as "no abstraction until a second implementation is
built and shipping." When the owner calls for an abstraction, the rule cashes out as a
question, not a veto: _name the second occupant and sketch it concretely_ — on paper is
fine. Designing an interface against a specific, worked-through imagined occupant (the
S³ propagator's connection multiplicity, a wavelength-packet transport value) is
extraction in the sense that matters. What stays forbidden is the only thing that was
ever really the enemy: abstracting against zero examples — generality for its own sake,
with no concrete occupant, real or sketched, pushing back on the design.

## The CPU reference: a standing companion, not a second renderer

Every piece of invariant-bearing mathematics gets a CPU implementation in TypeScript,
maintained alongside the GPU implementation as we go. The contract that keeps this from
doubling the cost of every feature:

- **The CPU reference is the executable definition of the math, not a port of the GPU
  architecture.** It is a deliberately naive scalar path tracer — recursive if that is
  clearest — optimized for readability and debuggability. No queues, no wavefront
  mirroring. If the CPU code is not obviously correct on reading, it is failing at its
  job.
- **Replayable sampling is the bridge.** Because both sides derive randomness from the
  same sample coordinates, the CPU can re-trace _the exact path_ the GPU traced —
  vertex by vertex, density by density — and the comparison is per-path and exact-ish,
  not merely statistical over images. Single-path replay against the reference is the
  primary debugging instrument, and it is built in milestone 1, not later.
- **The CPU side runs in f64.** The GPU is an f32 machine; the reference doubles as the
  higher-precision first attempt for the numerical-robustness questions (grazing hits, long
  products, scale ratios) that f32 will eventually raise.
- **Scope rule:** anything invariant-bearing (sampling math, densities and measures,
  material evaluation, propagator math) exists on both sides. Purely representational
  machinery (queue layouts, compaction, indirect dispatch plumbing) exists only on the
  GPU side — the reference has no equivalent and needs none.
- **Order of authorship:** for new mathematics, the CPU version is written first or
  concurrently. Settling the math in a debuggable f64 environment before meeting WGSL's
  debugging experience is the cheap order, and it gives the GPU implementation an
  first attempt from its first frame.

## Milestones

### Milestone S — the sampling system (first build target)

The randomness system is built first, before any rendering: it is the foundation every
invariant stands on (replay, the CPU bridge, future Metropolis), it is pure mathematics
with no WebGPU dependence — so it is built CPU-first in TypeScript, exactly per the
reference discipline — and it is the subsystem whose correctness is fully testable in
isolation (statistical tests, equidistribution, replay determinism) before a single
pixel exists. "Absolutely robust and capable of all we need" is the bar: the addressing
scheme must already accommodate every planned consumer (unidirectional PT, NEE/MIS,
media events, PSSMLT mutations, low-discrepancy backends), even though only the first
consumer gets built now. Decision doc: `01-sample-coordinates.md`. The WGSL counterpart
of the generator is small and follows once milestone 0 exists to host it.

### Milestone 0 — platform probes (days, not weeks; can run parallel to S)

The literal first code. A queue + indirect-dispatch skeleton on a toy workload, built to
produce numbers, not pictures:

- per-dispatch overhead on real hardware;
- bandwidth cost as a function of record size (the "how many bytes can a hot record
  afford" curve);
- megakernel vs. two-stage wavefront split on a trivial closed-form scene.

These numbers discipline every later representational choice, and writing the probes
teaches the WebGPU idioms (atomic-append queues, setup kernels, indirect args, single
command-encoder frames) on code that is allowed to be thrown away.

### Milestone 1 — the vertical slice, ruthlessly minimal

Spectral unidirectional path tracing on wavefront queues, plus its CPU reference and the
replay bridge between them:

- hero-wavelength spectral transport;
- counter-based replayable sampling with a simple per-bounce dimension-block scheme;
- two or three **analytic** primitives — no BVH, no meshes;
- one diffuse and one specular material (the delta-marking test);
- one area light with NEE + MIS (the measure-conversion test);
- film accumulation (no contention in the unidirectional case — plain stores);
- the TypeScript CPU reference and single-path replay, from the start.

Every invariant gets exercised; almost no representation gets frozen.

### Milestone 2 — the propagator forcing experiment

A constant-curvature propagator (S³ / H³), whose job is to break and then define the
propagator interface before anything calcifies around Euclidean assumptions. Constant
curvature is the right second occupant because geodesics _and point-to-point
connection_ have closed forms — and S³'s antipodal multiplicity exercises "connection
returns a set" without yet needing a numerical boundary-value solver.

### Deferred, deliberately

BVH and meshes, participating media, bidirectional methods, guiding, Metropolis,
differentiable transport, the renderer compiler. All real, all later. The milestones
above are chosen so that none of them is _foreclosed_ — which is different from being
built.

## The open-decision queue

Decisions worth arguing before or during milestone 0, each of which will get its own
numbered document when taken up.

### 1. The sample-coordinate scheme: how random decisions are addressed

The replayable-sampling invariant says every random number the tracer consumes is a
pure function of an explicit coordinate — nothing is drawn from hidden generator state.
Mathematically: a path is determined by a point in $[0,1]^\infty$, one axis per random
decision, and the estimator is an integral over that cube. The open question is the
_addressing scheme_: when a path makes a variable number of decisions (each bounce
draws numbers to pick an outgoing direction, pick a light sample, decide Russian
roulette, …), which axis of the cube does each decision read?

The naive scheme is sequential — each decision just consumes the next axis. Simple, but
then "axis 17" means different things on different paths (a path that hit glass at
bounce 2 consumed different counts than one that hit diffuse), which poisons everything
downstream: replay comparison, stratified sequences like Sobol (whose quality lives in
axis _identity_), and Metropolis mutations (which perturb specific axes and need them
to keep their meaning).

The opening position: give every bounce a **fixed block of axes with fixed meanings**
(e.g. axes 0–1 of each block = outgoing direction, axis 2 = light selection, …), so the
axis index is a pure function of (bounce number, decision kind) — independent of path
history. The random value itself comes from a stateless hash of (pixel, sample index,
axis) — "counter-based" — so any single decision is computable in isolation, which is
what makes single-path replay and the CPU bridge cheap. Fancier low-discrepancy
sequences can replace the hash behind the same addressing scheme later. The cost to
argue about: unused axes (a diffuse bounce doesn't consume every slot a glass bounce
would) and a hard cap on decisions-per-bounce that has to be chosen well.

### 2. The hot record: what a path carries between GPU stages

In the wavefront architecture, each live path exists between kernel launches as a small
struct in a buffer — the "hot record" — and every stage reads and writes it. Its size
is nearly proportional to the tracer's total memory traffic, which milestone 0 is
expected to show is the dominant cost. The open question: **which quantities ride in
the record, versus being looked up from stable buffers or recomputed on demand?**

Clearly riding: current position and direction, the wavelength(s) being transported,
accumulated throughput, the previous bounce's sampling pdf (needed one bounce later for
multiple importance sampling), a few flags (e.g. "last event was specular"), and the
path's identity (pixel and sample index — which, by decision 1, is also the key that
regenerates all of its randomness). Everything else has to argue its way in. The
opening size target is ≤ 64 bytes per path, revised once milestone 0 produces real
bandwidth numbers.
