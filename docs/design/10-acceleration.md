# 10 — Acceleration structures

**Status:** Proposed (2026-07-20, written at the owner's direction after a
prior-art research pass; awaiting the owner's read; the code follows on
approval, per doc 04 §7's "design argued in a doc before code"). This document
settles the Stage-2 acceleration design: how a ray finds what it hits, fast,
for a scene that will eventually hold triangle meshes, analytic primitives, and
signed-distance fields together, with instancing — and how that is split across
the two runtimes (`definition` f64, `optimized` f32).

The governing discipline (design/00): the *mathematics and interfaces* are
designed for the whole envelope now; the *machinery* (a GPU builder, a
wide-BVH traversal) waits for its measured trigger, its future shape pinned so
waiting costs nothing.

## 1. The principle: a primitive is boundable and intersectable

An acceleration structure answers one question — "of the many primitives in a
scene, which does this ray actually meet?" — quickly, by spatial organization.
It must not care *what* a primitive is, only two facts about it:

- **`bounds() → AABB`** — an axis-aligned box, in the ambient coordinate chart,
  that contains the primitive;
- **`intersect(ray, tMin, tMax) → Hit | null`** — the exact query.

That pair is the whole interface between "a thing in the scene" and "the spatial
index." Our `Shape` (doc 02 §5, `geometry/`) already provides `intersect`; it
gains **`bounds()`**. Nothing else about a primitive is exposed. This is
precisely the **procedural-primitive** model the whole real-time field
converged on: DirectX Raytracing and Vulkan RT let a bottom-level structure hold
either built-in triangle geometry *or* "AABB geometry" — a box plus a custom
intersection routine (DXR spec; Vulkan RT). Meshes, spheres, quads, and SDFs
are all just boundable, intersectable primitives; the BVH branches on none of
them.

**The aggregate is a primitive.** The structure that indexes primitives answers
the same two questions itself — so it *is* a primitive (doc 05's "the aggregate
is a primitive"). That is load-bearing twice: it makes an accelerator swap in
transparently behind `Aggregate.intersect`, and it makes *two-level*
acceleration (D2) simply an aggregate whose leaves are transformed aggregates.

## 2. The eventual target

The design must serve, without a later rewrite, a scene holding all of:

- **triangle meshes** (the dominant case, up to millions of triangles);
- **analytic primitives** (spheres, quads — exact bounds, exact intersect);
- **signed-distance fields** (a domain box + sphere-tracing intersect; recent
  work even builds hierarchies *of* SDF primitives — Lipschitz Pruning);
- **instances** — many copies of one object under different transforms.

All four reduce to boundable + intersectable primitives (§1). Instancing is the
one that shapes the *structure*, because it demands two levels (D2).

## 3. The decisions

### D1 — Primitives are boundable + intersectable

`Shape` gains `bounds() → AABB`. `AABB` (a min/max pair of ambient points) lives
in **`accel/`** — the spatial-index substrate, below geometry in the DAG — and
geometry's shapes *produce* AABBs: the same producer/consumer split as
`ErrorBound` (geometry mints it on a hit, the propagator consumes it in
`displace`). Concretely: `sphere.bounds() = [c − r, c + r]`; `quad.bounds()` is
the min/max of its four vertices; a mesh triangle bounds itself; an SDF's box is
its declared domain; an instance's box is its transformed child box.

### D2 — Two-level eventual, single-level now

Instancing and per-object rebuild demand the industry-standard **two-level**
structure: a **TLAS** over instances (each instance = a transform + a reference
to a **BLAS**), a **BLAS** per object (DXR spec; Vulkan RT; Embree; OptiX). It
buys instancing (one BLAS, many transforms), cheap animation (rebuild only the
TLAS when a transform changes), and heterogeneity (a BLAS is a mesh BVH *or* a
set of procedural primitives).

But v1 has no meshes and no instances. So **v1 is a single-level BVH** over the
scene's analytic primitives, and the two-level split lands **additions-only**
(doc 04 §4): an `instance` type (`{ transform, BLAS }`), a TLAS aggregate over
instances, and a transform-the-ray-into-instance-space step at the TLAS→BLAS
boundary. The single-level BVH becomes a BLAS untouched, because "the aggregate
is a primitive" makes a TLAS literally an aggregate over transformed
aggregates.

### D3 — The build/traversal split maps onto the two runtimes

This is where our two-runtime architecture and the field's "reference BVH vs
production BVH" split coincide exactly.

**`definition` (f64 CPU):** a **binned surface-area-heuristic (SAH)** binary BVH
with **recursive** traversal. The SAH (MacDonald & Booth 1990; Wald 2007) is the
quality gold standard; binned SAH (pbrt-v4's `BVHAggregate`) is its simple,
high-quality, obviously-correct realization. Speed is irrelevant here — this is
the *definition* of a good BVH, checked `=== linearAggregate` (§5). No
cleverness.

**`optimized` (f32 GPU):** the machinery is **reserved, its shape pinned, its
selection a measured decision** — never committed blind, the evidence-tier rule
that governed the R1 wavefront verdict. The pins, from the current state of the
art:

- **Build:** a parallel builder — LBVH/HLBVH (Morton codes) is
  fastest-but-lower-quality; **H-PLOC** (HPG 2024) reaches BVH-SAH quality within
  ~15% of LBVH build speed (H-PLOC; NexusBVH); PLOC++ is its predecessor. Which
  one is a benchmark on the real workload, not a paper choice.
- **Traversal:** a **compressed wide BVH** — **CWBVH** (Ylitie, Karras & Laine,
  HPG 2017): BVH8, 80 B/node, a compressed stack, ~2× faster incoherent traversal
  at 35–60% the memory (CWBVH; obvhs), with recent refinements (fused collapsing;
  DOBB oriented boxes). The traversal stack is a fixed-size struct — the
  bounded-state rule (doc 02 §9), which is what lets a BVH exist in WGSL at all.

The `optimized` BVH is checked `=== definition` through the microscope — so no
GPU sophistication is trusted until it reproduces the definition's hits.

### D4 — Traversal operates on bounded chords (already in the interface)

A BVH ray-box test assumes a *straight* ray. In a curved space the "ray" is a
geodesic, so the propagator's **chord-march** (doc 02 §15, Q5, at M2) feeds
geometry deviation-bounded *straight chords* to intersect against boxes,
refining per chord. The seam is free: our `Aggregate.intersect(ray, tMin, tMax)`
already takes `tMin`/`tMax`, and that bounded interval *is* the chord. The only
obligation now is that the slab test **respect `tMax`** (which correctness
requires anyway) and never assume `tMax = ∞`. Boxes live in the ambient chart
(euclidean: ℝ³; a general space supplies its chart via doc 02 §15's
`coordinates(p)` M2 seam).

## 4. What v1 is

A single-level **binary BVH**, built **binned-SAH**, traversed **recursively**,
in the **`definition` runtime**, over `Shape`s that now expose `bounds()`,
behind the existing `Aggregate` interface — a drop-in for `linearAggregate`.
Nothing else. Everything in D3's reserved column and §6 is an addition behind
the primitive abstraction.

## 5. The gate: `=== linearAggregate`

The BVH is a *pure optimization* over the same intersectors, so its correctness
is exact and mechanically checkable — the strongest gate the module can have:

- **`bvh === linearAggregate`** over a large randomized stress (hundreds of
  random shapes, thousands of random rays): identical `primId`, `t`, and
  position — bit-identical, because the winning primitive's `intersect` is
  deterministic. The one exception is two primitives at *exactly* equal `t` (a
  measure-zero tie); the test acknowledges it (compare `t` and position; allow
  either `primId` on an exact tie).
- **AABB soundness** — every primitive's surface lies inside its `bounds()`.
- **Hierarchy invariant** — every child box nests within its parent; every
  primitive is reachable exactly once.
- **`occluded === linearAggregate.occluded`.**

Correctness is `=== linear`. Traversal **speed** is a separate *measured*
follow-up (the evidence tier), never a correctness gate: a slow BVH that agrees
with linear is correct; a fast one that disagrees is a bug.

## 6. Reserved, with triggers (additions-only, doc 04 §4)

| Addition | Trigger | Pinned shape |
|---|---|---|
| Two-level TLAS/BLAS | instancing or per-object rebuild | aggregate-over-transformed-aggregates (D2) |
| Mesh primitive (triangle) | meshes | a `Shape` with `bounds()` + `intersect` (D1); shading-normal apology per doc 02 §15 |
| SDF primitive | implicit surfaces | domain box + sphere-tracing `intersect` (D1) |
| GPU BVH (build + traversal) | the `optimized` runtime (stage 5+) | H-PLOC/PLOC++ build, CWBVH traversal, bounded-state stack — measured (D3) |
| Curved-space chord traversal | M2 (a non-Euclidean propagator) | chord-march feeds bounded chords through the same `Aggregate` signature (D4) |

## Boundaries

This document does not: build the two-level structure, the GPU BVH, meshes,
SDFs, or instancing (all reserved above); choose the `optimized`
build/traversal algorithm (a measured decision at stage 5+, not a paper one);
specify AABB *layout* for the GPU (an engine packing decision); or make quality
(traversal speed, SAH cost) a correctness gate — the gate is `=== linearAggregate`,
and quality is measured separately.

## Sources

- DirectX Raytracing (DXR) functional spec — two-level AS, procedural/AABB
  geometry, intersection shaders:
  https://microsoft.github.io/DirectX-Specs/d3d/Raytracing.html
- Vulkan Ray Tracing best practices (Khronos) — TLAS/BLAS, hybrid geometry:
  https://www.khronos.org/blog/vulkan-ray-tracing-best-practices-for-hybrid-rendering
- H-PLOC: Hierarchical Parallel Locally-Ordered Clustering (HPG 2024, AMD
  GPUOpen): https://gpuopen.com/download/HPLOC.pdf ; reference implementation
  NexusBVH: https://github.com/StokastX/NexusBVH
- PLOC++ (Intel): https://cdrdv2-public.intel.com/737298/ploc-for-bounding-volume.pdf
- CWBVH — Ylitie, Karras & Laine, "Efficient Incoherent Ray Traversal on GPUs
  through Compressed Wide BVHs" (HPG 2017):
  https://www.semanticscholar.org/paper/Efficient-incoherent-ray-traversal-on-GPUs-through-Ylitie-Karras/7d4816055b1a9aecb75f36e5e6ab5948b1354ed1
  ; reference implementation obvhs: https://github.com/DGriffin91/obvhs
- Fused Collapsing for Wide BVH Construction (CGF 2024):
  https://onlinelibrary.wiley.com/doi/10.1111/cgf.70213
- DOBB-BVH — oriented bounding-box wide BVHs (2025):
  https://arxiv.org/html/2506.22849
- Lipschitz Pruning: Hierarchical Simplification of Primitive-Based SDFs
  (CGF 2025): https://onlinelibrary.wiley.com/doi/10.1111/cgf.70057
- SAH origins: MacDonald & Booth, "Heuristics for ray tracing using space
  subdivision" (Visual Computer 1990); Wald, "On fast Construction of SAH-based
  Bounding Volume Hierarchies" (RT 2007). pbrt-v4's `BVHAggregate` (binned SAH,
  github.com/mmp/pbrt-v4) is the `definition`-runtime reference. Embree and
  OptiX are the production two-level references.
