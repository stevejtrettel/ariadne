# executions/optimized/  (was engine/)

**Bucket:** Carry — the fast runtime · **Status:** Stage 5+

The fast f32 wavefront renderer, built from device-stamped measured decisions
(R1 fused decomposition, 64 B AoS hot record, indirect dispatch, P7 fixed-point
film). Kernels, queues, layouts, packing, films. Shared decision math is
assembled from the estimator's WGSL twin so the four-copy BSDF branch cannot
re-form. Streams paths (frontier only) except where a technique needs a stored
log (e.g. a BDPT light subpath). f32 / GPU / wavefront are means to the purpose
(be fast), and are checked against `definition/`.

Refs: doc 02 §12, docs/experiments/, doc 06 §3.
