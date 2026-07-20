# 06 — The code map: buckets, folders, and the coupling criterion

**Status:** Proposed (2026-07-20, written at the owner's direction after the
Stage-2 organization conversation; awaiting the owner's read; not yet through
doc 04 §8's review posture). This document maps `src/`: what each folder holds,
and the reasoning that placed it. It is the companion to doc 05 (which argued
the scene-occupant capability model — one thread of Stage 2); here the *whole
tree* is organized. The folder skeleton it describes was created as empty homes
with role-READMEs **ahead of the code**, per the owner's directive — "a
built-in structure to consider as we grow." Empty and reserved folders are
expected; they are homes, not claims that anything is built.

---

## 0. Two organizations, not one

There are two ways to divide this system, and they do **not** coincide:

- **Buckets** organize the *mathematics by role in the answer* — a conceptual
  lens.
- **Folders** organize the *code by cohesion* — what is natural to build and
  read together.

Most of the time they align. Where they don't, a single cohesive folder serves
several buckets, and that is expected, not a defect. §5 catalogs the
exceptions. Keeping the two ideas separate is what lets the folder tree be flat
and honest while the role-grouping lives in prose.

## 1. The four kinds of decision

Read off the measurement. A pixel value is one pairing, in a space $M$:

$$I_j = \langle W_j, L\rangle, \qquad L = (I - T)^{-1} L_e.$$

Every decision in the system is one of four *kinds*:

1. **Is** — what the answer *is*. The physics. Invariant: two correct renderers
   must agree on it. The f64 definition execution embodies this bucket.
2. **Compute** — how you *evaluate* the pairing. The method. A choice — many
   methods, one answer. The estimators live here.
3. **Carry** — how the objects are *instantiated*. Not a peer bucket but a
   **modality**: the same mathematics realized in two executions (f64 reference,
   f32 engine), with records/profiles/layouts.
4. **Plumbing** — the harness *around* the mathematics: input (scene parsing),
   output (image write), the app/driver shell. Not modeling — deliberately
   outside the buckets, and mostly out of scope (doc 03).

## 2. "Is" has three members, routed by capability

The pairing's ingredients are the members of the "Is" bucket:

- **Stage** ($M$ / the propagator) — the space both sides inhabit. A *shared
  substrate*: it is forced to be separate because the scene and the measurement
  do not import each other (doc 03 §5), yet both need the space. It owns the
  spreading/coupling geometry.
- **Light field** ($L$) — everything that *determines* the equilibrium
  radiance: emission, the loci where events happen (geometry), and scattering
  (materials), bound by the scene.
- **Camera** ($W$) — the measurement: a pose + response functional + film. The
  *probe* side. It carries **no occluding body** — a body would leak the sensor
  into $T$ and break the reuse property (doc 03 §1); the pose is only where the
  response is anchored.

The clean rule is **per-capability, not per-object** (doc 05): `intersect`
(having a body) routes to the light field / $T$ *always*, because occlusion
determines $L$; `emit` routes to the light field / $E$; `respond` routes to the
camera / $W$. So an object spanning roles routes each capability independently —
an area light is `{intersect → light field, emit → light field}`; a physical
camera housing, if ever modeled, is a *separate scene object*, not part of the
measurement.

## 3. Carriage is a modality, not a peer

The two executions run the *same* mathematics, so "how it is carried" is *which
execution instantiates it* — records, profiles, byte layouts. Every "Is" and
"Compute" object exists in both representations. The *vocabulary* of what can be
carried (what a vertex holds) is math and lives up in the buckets; only the
*layout* is Carry. That is why `path-record/` (the vocabulary) sits above both
executions while each execution owns its own layout.

## 4. The coupling criterion — when a name becomes a folder

Two orthogonal questions decide the tree:

**Q1 — does this name become a folder?** Only if its contents are a **tight
cluster**: small pieces that mutually reference and are read together as one
process. `estimator/` earns a folder — `pt.ts` imports the walk, the MIS, the
contribution. **Loosely-coupled, independent concerns get separate flat
folders** (`geometry/`, `materials/`, `scene/` — the "light field" is not a
folder). A name that merely *groups* independent concerns — "the light field,"
"the caches," the buckets themselves — is **narrative**: it lives in this
document, never in the directory tree.

**Q2 — does a folder hold occupant subfolders?** Only for a family of
**interchangeable implementations of one interface**: `propagator/spaces/`
(euclidean, s³), `geometry/shapes/` (sphere, quad, mesh),
`estimator/techniques/` (nee, emissive-hit, bdpt). This is orthogonal to Q1 and
applies inside any substrate.

Worked example of the criterion in force: the transport-cache family
(photon map, guiding tree, reservoir, radiance cache) is **loose** — different
queries, never used together — so it flattens like the light field, *not* into
one folder. (One placeholder `caches/` exists for now with the split recorded
in its README; see §6.)

## 5. The straddlers (modules ≠ buckets)

A few cohesive folders legitimately serve several buckets; splitting them would
fracture something real:

- **`endpoints/`** — emitters (light field) and sensors (camera) share the
  symmetric sampling machinery. Roles differ; the machinery is one.
- **`measure/`** — the physical coupling is Stage; the density algebra is
  Compute. It is the *hinge* between "Is" and "Compute."
- **`spectral/`** — the λ axis is a domain coordinate (Is), the CIE response is
  camera (Is), the hero-wavelength draw is Compute.
- **the film** — pixel identity is camera (Is); accumulation discipline is a
  property of the (estimator, film) pair (Compute), so it lives in the
  executions.

These are the gap between organize-by-role and organize-by-cohesion, not leaks.

## 6. The map

Grouped by narrative bucket (the group headers are prose, **not folders**);
each entry is a flat top-level folder; `→` marks occupant subfolders; `[R]`
marks reserved.

```
Foundations
  measure/         density algebra + the measure vocabulary (hinge)
  spectral/        the λ coordinate + CIE response
  sampling/        primary sample space: axes, providers, streams

Stage
  propagator/  → spaces/     the space: geodesics, connection, spreading, offset

Acceleration  (cross-cutting; does not change the answer)
  accel/  → bvh/ kd-tree/ grid/   spatial-index substrate; transparent aggregates

Light field  (narrative)
  geometry/  → shapes/       loci: shapes, intersection, surface frames
  materials/                 chart-local scattering (trichotomy DecomposedMeasure)
  endpoints/ → emitters/ sensors/   symmetric sampling pair (sensors → camera)
  scene/                     binds (T, E) — the determinant of the light field

Camera  (narrative)
  measurement/               sensor pose + response W + film binding

Method  (narrative)
  estimator/ → techniques/ drivers/   walk, mis, contribution, pt, lt (tight cluster)
  (sampling/ above is also Method)

Carry  (narrative)
  path-record/               shared vertex/path vocabulary, identity, aux versioning
  executions/ → definition/ optimized/   two runtimes of one math:
                             definition/ = authoritative f64 executable definition,
                             optimized/ = fast f32 wavefront (checked against it)
  instruments/               fork comparators, microscopes, parity harness
  lab/                       observability pages

Transport caches  (narrative)  [R]
  caches/                    one home for now; splits into flat siblings (README)

Reserved substrates  [R]
  media/                     σ fields, phase functions — extends T to volumes
  temporal/                  shutter time / transient — a domain coordinate
  transport-value/           the compound carried quantity (name provisional)
  parameter-registry/        stable scene-parameter addressing

Plumbing (fourth bucket)  [R]
  io/                        scene parser, image output
```

## 7. Reserved substrates and their triggers

Named now so their later arrival is an addition-in-place, never a re-homing
(the additions-only property, doc 04 §4):

| Folder | Trigger | Note |
|---|---|---|
| `caches/` | VCM or guiding | splits into `photon-map/ guiding/ reservoir/ radiance-cache/` |
| `media/` | participating media | extends the light field to volumes (doc 02 §15) |
| `temporal/` | motion / transient | a domain coordinate, parallel to `spectral/` |
| `transport-value/` | first additive component | polarization / path-length / differentials; **name provisional** |
| `parameter-registry/` | differentiable / scene editing | doc 02 §14, doc 03 §3 |
| `io/` | leaving research scope | parser out of scope now (doc 03) |

## 8. Coverage

Walking the envelope (curved propagators, media, meshes, BDPT/VCM/MLT/ReSTIR,
guiding/photon maps, manifold NEE, differentiable, motion, polarization), every
one homes: features that seem homeless *spread* across buckets, each piece
homing by role. The only class deliberately outside the buckets is the plumbing
(§1.4). The full audit is in the conversation record that produced this
document.

## Boundaries

This document does not: build anything (the skeleton is empty homes ahead of
code); finalize folder names (`transport-value/` is explicitly provisional, and
the cache split names are proposals); settle occupant contents (per-folder
READMEs carry local detail, and the interface layers live in docs 02/03/05);
or re-open the bucket derivation — it records the outcome of the Stage-2
organization conversation for review under doc 04 §8.
