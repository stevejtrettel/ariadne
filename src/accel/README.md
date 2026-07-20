# accel/

**Bucket:** cross-cutting acceleration (never changes the answer) · **Status:** active (Stage 2, first client = geometry)

The spatial-index substrate: the shared build machinery (Morton codes, SAH,
tree/grid layouts) plus the structures in `bvh/`, `kd-tree/`, `grid/`. The key
idea — an accelerator is an occupant that implements the *same query capability*
as the things it indexes (a BVH is an `intersect`-provider over other
`intersect`-providers), so it is **transparent** to callers: the "aggregate is
a primitive" pattern (doc 05). Reference traversal is simple recursion; engine
traversal is a bounded-stack struct (doc 02 §9). Used by geometry now; lights,
caches, and media later — build quality accelerators everywhere they help.

Refs: doc 06 §2/§4.
