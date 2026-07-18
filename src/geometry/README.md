# src/geometry — Surface Geometry and Intersection

The analytic primitives of the milestone-1 slice (spheres, quadrilaterals) and
their ray intersection, plus the f64 vector helpers the CPU side builds on.
A **domain module**: pure mathematics, twinned CPU/GPU (the WGSL twin
`geometry.wgsl` arrives with the engine's math library; parity tier:
tolerance — see design/06).

The quad intersector splits into two triangles (Möller–Trumbore), which is
exact for the measured, deliberately non-planar Cornell quads. Winding defines
front faces: n = (v1−v0) × (v2−v0). The triangle test is exported (matching
the public WGSL twin `intersect_triangle`) so the path transcript can derive
which triangle a quad hit landed on, the same way the GPU does (design/07).

Numerical form (design/08, both twins): the sphere uses the stable quadratic
(closest-approach discriminant, q-formula roots) with the hit point
**reprojected** onto the sphere; triangles return the hit point **from the
barycentrics** (base vertex added last). Both choices make position error
scale with primitive-local magnitudes instead of ray length — the property
the propagator's origin offset relies on. Measured: sphere parity 1.7e-3 →
2.8e-5 (experiments 004 → 008).

Scope note: intersection here is _traversal_ of the Euclidean propagator's
straight-line segments. When a non-line propagator arrives (milestone 2),
tracing joins the propagator contract (`src/propagator/`) and this module
narrows to surface geometry proper. The vector helpers are Euclidean-implicit
metric operations until the same moment.
