# executions/

**Bucket:** Carry — the runtimes · **Status:** active

Two runtimes that execute the _same_ domain mathematics in two representations.
They do **not** contain the math — that lives in the domain modules (`geometry/`,
`materials/`, `estimator/`, …) as f64 TypeScript with WGSL twins; the executions
_orchestrate_ it into a render (drivers, film, scheduling, packing).

They are distinguished by **purpose**, not by hardware — the hardware and
precision are consequences of the purpose (doc 06 §3):

- **`definition/`** — the authoritative, readable _executable definition_.
  Presumed right; the standard the other is checked against. Realized f64 / CPU /
  direct _because_ that serves readability and trust.
- **`optimized/`** — the fast deliverable, built from device-stamped measured
  decisions, checked against `definition/`. Realized f32 / GPU / wavefront
  _because_ that serves speed.

The two **never import each other** (a lint-enforced DAG rule); they meet only
through the comparators in `instruments/`, which run the twins on the same seeds
and name the exact quantity that forks. This split is provisional — it may grow
a third runtime, or change shape, as the code develops (owner note, 2026-07-20).

Refs: doc 02 §12, doc 06 §3.
