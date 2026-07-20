# src/

The renderer, organized so a folder's place answers "where does this appear in
the mathematics?" The **reasoning** — the buckets, the per-capability routing,
and the coupling criterion that placed every folder — is
[docs/architecture/06-code-map.md](../docs/architecture/06-code-map.md). This
file is just the index.

The group headers below are **narrative, not folders** (there is no
`light-field/` directory). `→` marks occupant subfolders; **[R]** marks
reserved homes, empty until their trigger.

**Foundations**
- `measure/` — density algebra + the measure vocabulary (hinge: Is↔Compute)
- `spectral/` — the λ coordinate + CIE response
- `sampling/` — primary sample space: axes, providers, streams

**Stage** — the space light lives in
- `propagator/` → `spaces/` — geodesics, connection, spreading, offset

**Acceleration** — cross-cutting; never changes the answer
- `accel/` → `bvh/ kd-tree/ grid/` — spatial-index substrate; transparent aggregates

**Light field** (narrative) — everything that determines L
- `geometry/` → `shapes/` — loci: shapes, intersection, surface frames
- `materials/` — chart-local scattering (trichotomy DecomposedMeasure)
- `endpoints/` → `emitters/ sensors/` — symmetric sampling pair (sensors → camera)
- `scene/` — binds (T, E)

**Camera** (narrative)
- `measurement/` — sensor pose + response W + film binding

**Method** (narrative) — how the pairing is evaluated
- `estimator/` → `techniques/ drivers/` — walk, mis, contribution, pt, lt
- (`sampling/` is also Method)

**Carry** (narrative) — the two executions and their instruments
- `path-record/` — shared vertex/path vocabulary, identity, aux versioning
- `executions/` → `definition/ optimized/` — two runtimes of one math:
  `definition/` is the authoritative f64 executable definition, `optimized/`
  the fast f32 wavefront deliverable (checked against it); they never import
  each other
- `instruments/` — fork comparators, microscopes, parity harness
- `lab/` — observability pages

**Transport caches** (narrative) **[R]**
- `caches/` — one home for now; splits into flat siblings when built

**Reserved substrates [R]**
- `media/` · `temporal/` · `transport-value/` (name provisional) · `parameter-registry/`

**Plumbing [R]**
- `io/` — scene parser, image output (out of scope now)
