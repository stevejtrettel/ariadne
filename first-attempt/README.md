# first-attempt/ — the frozen milestone-1 proof of concept

The renderer's **first attempt**: the milestone-1 POC (spectral unidirectional
PT with NEE+MIS, a light tracer, CPU+GPU twins, microscopes). It produced
acceptable images once, which makes it **worth a glance — not an authority.**

Its role in the rewrite is deliberately small:

- **A reference to look at, never to copy.** It was hastily coded. The new
  system is derived from first principles — the math and the physics — and
  confirmed by principled experiments: χ² of samplers against their declared
  densities, energy conservation, reciprocity, analytic witnesses, and
  cross-estimator convergence. Matching this first attempt is at most a
  *secondary* sanity check ("it seemed to work"), never the definition of
  correct, and any disagreement beyond ULP noise is a **finding** — not an
  automatic loss to the old code.
- **A source of individual verified computations** (an intersector formula, an
  offset constant) that may be *re-derived* cleanly in a home chosen from
  scratch and cross-checked here — the numbers cross over, the file placement
  never does.

**Frozen:** byte-for-byte the committed POC. Its internal files still say
"oracle" (the name it was moved under) — a historical artifact left untouched
by the freeze, not a live reference. It stays fully green and remains *a*
working renderer until its successor passes on first-principles grounds, then
it is deleted. Production `src/` never imports it; only tests do, for the
secondary cross-check.

The real correctness authority is the **microscope** in `src/instruments/` —
built from our own mathematics, comparing our two runtimes (`definition/` f64
vs `optimized/` f32) path-by-path. It owes nothing to this folder.
