# 04 — Review round 2: verification and generalization stress, adjudicated

**Status:** Record (2026-07-20). Round 2 ran the two narrow charges of
doc 02 §16 against revision 2: a **mathematical-fidelity verifier**
(check the round-1 fixes were incorporated correctly; attack anything
new) and a **generalization stress reviewer** (audit the constraints
ledger item by item; paper-port the four occupants round 1 never
tested — PSSMLT, path guiding, manifold NEE, ReSTIR/GRIS). All findings
adjudicated and applied same day. **Outcome: the machine-review process
has converged; the remaining gate is the owner's read.**

## The headline results

1. **No interface sketched in revision 2 was changed by either
   review.** All four un-ported occupants ran against the sketches
   without breaking one. The ledger audit found no adjudicated item
   foreclosed or watered down.
2. **The math verifier returned a conditional pass**: zero wrong
   mathematics (the Wronskian symmetry claim was proved from scratch —
   A(ℓ)ᵀ = B(ℓ) via constancy of the Wronskian; the shared-prefix
   lemma's six hypotheses verified complete; the based-germ fix
   verified to determine everything foreign evaluation needs). Three
   sentence-level blocks, all applied:
   - **B1**: doc 00 §6b's convergence theorem needed *uniform* loss
     (counterexample: albedo a(x) = 1 − x² — pointwise loss everywhere,
     ∫ dx/(1−a) divergent). Now "loss uniformly bounded away from
     zero," with the spectral-radius equivalent named.
   - **B2**: the quarantine theorem gained hypothesis (c) — strictly
     positive continuation probability at every depth. Coverage must
     hold in *length*, not only direction; a maxDepth cap is §6d's
     policy bias and the theorem now carries the hypothesis instead of
     hiding it.
   - **B3**: the measure algebra's *encoding* was still "vacuous in
     motion" — a TS intersection brand strips under arithmetic, so the
     "only measure-erasing operation" claim was falsified by its own
     sketch. Resolved by honesty plus enforcement: the prose says
     *sanctioned*, the throughput fold is named as the one sanctioned
     untyped operation, and §13 gains the type-aware lint rule that
     delivers the closure the brand cannot.
   - C-level pins applied: the Jacobian value convention (J = dF/dT
     along the minting germ), germ coherence as a constructor
     obligation, "unit speed" generalized to a declared affine
     normalization (null geodesics have no arclength — the doc's own
     Kerr example demanded it), stage 3 added to the re-baseline gate
     class (η² factors telescope in ℝ, not bitwise), and the η²
     convention pinned to a formula-asserting test in stage 3's design
     doc.
3. **The generalization findings all landed on the ledger**, seven
   amendments (recorded in 03 §4 with this document as source), the
   sharpest being that the round-1 ledger had **dropped a residual doc
   00 explicitly recorded "so it cannot be discovered twice"** — the
   matrix Jacobi propagator d(exp) for manifold methods, invisible to
   Euclidean and S³ occupants alike, i.e. the exact silent-omission
   pattern the Q5 pinning was designed to prevent, committed by the
   adjudication itself. Restored, with the M2 conditioning/exact-zero
   obligations beside it.
4. **One positive result worth its own line**: random-replay shift
   mappings (ReSTIR's cheapest form) are well-defined *by construction*
   under semantic axis addressing — axis meaning never depends on path
   history, so a shift is an `OverlayProvider` composition with PSS
   Jacobian 1. A Milestone-S design choice quietly pre-paid for
   ReSTIR; the same provider composition is PSSMLT's chain mechanics.

## Stopping-rule assessment, and why machine review stops here

Strictly: round 2 changed two stated theorems (doc 00), one enforcement
line (doc 02 §13), and seven ledger commitments — but **zero interface
sketches**. The trajectory across rounds is monotone: round 1 broke
interfaces; round 2 touched only theorem clauses and deferred-shape
commitments; the findings' depth is strictly decreasing while reviewer
effort is not. A third fleet round would be beyond the knee of the
curve — reviewers hunting to justify their charge produce plausible
additions, the failure mode the deletion pass exists to reverse.
Machine review is therefore **declared converged**: the amendments are
applied, and per the protocol's own hierarchy ("the owner's read is
primary"), the remaining gate for commitment to refactor stage 1 is the
owner's slow read of docs 00 and 02 — with 03 §4's amended ledger as
the companion piece, since it now carries every future-occupant
obligation the reviews extracted.

What the owner's read should weigh hardest, per the accumulated
evidence: doc 02 §3–§4 (the measure algebra's enforcement posture and
the propagator contract — the geometer's home ground), §9's MisState
hypotheses (the shared-prefix lemma is the one place revision 2
knowingly builds on an assumption BDPT will demolish, with the
migration named), and §15's stage gates (the bit-identity vs
re-baseline classification per stage). If that read produces no
interface-changing finding, the stopping rule is satisfied and stage 1
(the measure algebra + based germs + spreading) begins, with its design
argued per house rule in a design doc first.
