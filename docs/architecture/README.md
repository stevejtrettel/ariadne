# architecture/

The top-down layer. Where `docs/overview/` records the worldview written
_before_ building and `docs/design/` records one decision at a time,
this folder records the **system-level synthesis** — the mathematical
vocabulary the renderer is organized around and the component
architecture built on it — written _after_ real occupants existed to
test it against (design/00's second-occupant rule, applied to the
architecture itself: milestone 1 produced two occupants of path
construction and two of observation, which is what authorized fixing
names).

The discipline inherited from the rest of docs/: positions are argued,
hypotheses are named, claims of automaticity are treated as the
characteristic failure mode, and every document states what it does
_not_ guarantee. Vocabulary here earned its place by surviving
adversarial review: seven independent fresh-context reviews across two
rounds (occupant paper-ports of BDPT, media, PSSMLT, guiding, manifold
NEE, and ReSTIR; a clean-room redesign with a registered prediction; a
deletion pass; two mathematical referees) — zero findings of wrong
mathematics, every interface reshaped or confirmed by the process.

**The reading set, in order:**

- `00-s3-pressure-test.md` — the transport vocabulary (measurement /
  technique / estimator, with the amendments that survived scrutiny)
  pressure-tested against S³, the Milestone-2 forcing geometry, on
  paper before any code. Trajectory-valued segments with germ identity,
  the incompleteness quarantine and the propagator capability ladder,
  the spreading/tilt split, registered predictions for Milestone 2.
  Carries dated amendments from both review rounds.
- `01-critique-record.md` — how the vocabulary was hardened before doc
  00: the seven findings against the initial unification story (with
  what survived), and the adjudication of an external architecture
  proposal — adopted mechanisms recorded in full, rejections with
  reasons.
- `02-component-architecture.md` — **the final recommendation
  (Proposed; awaiting the owner's read):** the complete component
  architecture — principles (including chart-locality, ambient opacity,
  the bounded-state rule, the always-whole CPU renderer), the pruned
  module tree with interface sketches (the measure algebra, based
  germs with |det A| spreading, chart-local materials with
  TransportMode live, symmetric endpoints, the factored walk with its
  stated MIS hypotheses, thin PT/LT compositions), the refusal list
  with triggers, **the constraints ledger binding every deferred
  interface's shape** (§15 — extracted from the occupant paper-ports),
  the six-stage in-place refactor plan with gates, and the stopping
  rule. Self-contained: reading 00 + 01 + 02 is the whole proposal.

- `03-scene.md` — the scene given its first-class home (2026-07-20,
  under the owner's zero-inheritance directive; amended same day on
  the owner's review): what a scene is mathematically — (T, E),
  exactly the data that determines the equilibrium light field, with
  the **measurement** (sensor + film binding, the W_j side of
  I_j = ⟨W_j, L⟩) as its separate sibling; the scene-names-its-
  propagator binding, stable identity as contract, plain-data
  representation with authoring machinery out of scope.
- `04-rewrite-plan.md` — **the operative structural plan**, superseding
  doc 02 §2 and §16: the eventual tree designed from the envelope and
  the §15 ledger (version 1 is its prefix by construction), the
  additions-only property, the observation vocabulary re-homed above
  both executions, the POC-as-frozen-first attempt protocol, seed
  compatibility as a binding constraint, and the rewrite staged by
  functionality with per-path first attempt gates.
- `05-scene-occupants.md` — the scene-occupant **capability model**
  (2026-07-20, owner-directed; one thread of Stage 2): every occupant is
  described by which of three capabilities (`intersect` / `sample` /
  `evaluate`) it provides; emitters and sensors are a radiometric role on a
  geometric carrier; materials and emitters are one `DecomposedMeasure`
  seen from two sides; strategies name their capability and abstain
  honestly when it is absent.
- `06-code-map.md` — the **code map**: the four kinds of decision
  (is / compute / carry / plumbing), "Is" as stage + light field + camera
  with per-capability routing, carriage as a modality, the coupling
  criterion that decides when a name becomes a folder, and the full `src/`
  tree with reserved substrates and triggers. The `src/` skeleton
  (empty homes + role-READMEs) was created ahead of the code from this.

- `reviews/` — archived review-round records (round-1.md, round-2.md):
  the raw adjudications behind 02. Historical — their internal
  cross-references use the superseded 03/04 numbering, and everything
  operative from them was absorbed into 02 §15 and 00's dated
  amendments. Kept as appendices; deletable without loss of operative
  content.

Numbers 05+ are free for future documents (the architecture-era design
docs the rewrite stages will produce).

The flow with the other folders: overview set the invariants → design
argued the decisions → experiments returned the evidence → architecture
synthesizes what the built system demonstrates, and feeds the next
round of design.
