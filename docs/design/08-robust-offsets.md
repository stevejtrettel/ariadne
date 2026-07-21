# 08 — Robust intersection and origin offsets: retiring ORIGIN_EPSILON

**Status:** Accepted (owner approval 2026-07-17 — "all three parts";
implementation same day, acceptance in experiment 008). Triggered by the
standing trigger experiment 005 registered ("any scene with
(distance²/radius)·ε_f32 approaching the offset re-opens the scaled-epsilon
decision") and experiment 007 fired: both named image anomalies — the R2
dark pixel and the glass firefly — are the flat 1e-3 offset losing to
~2–3e-3 f32 hit-position error at Cornell scene scale.

## The problem, mechanically (what 004 + 007 established)

Three compounding facts:

1. **The sphere intersector is numerically naive.** Both twins compute the
   quadratic as `b² − c` at world magnitudes: for a camera ray (|o−c| ≈
   1068), b² ≈ 1.1e6 where one f32 ulp is 0.06–0.125 — catastrophic
   cancellation measured at 1.7e-3 relative (experiment 004, finding 1;
   error ∝ (distance/radius)²·ε_f32).
2. **The hit point inherits the error and is never repaired**: `origin +
t·direction` lands up to ~3e-3 _off the true surface_ (experiment 007's
   f64 measurement: 1.9–3.2e-3 outside the glass sphere).
3. **The escape offset is a flat constant of the same size.** ORIGIN_EPSILON
   = 1e-3 was chosen against f64 noise (its comment pre-registered exactly
   this risk); against 2–3e-3 f32 error it under-compensates, producing
   phantom re-entry vertices (the firefly: spawn-ray face) and marginal
   self-occlusion (the dark pixel: shadow-ray face, decided by R2's ~1e-4
   reconstruction seam).

An offset-only "fix" (bump the constant) would trade acne for light leaks,
stay scene-scale-dependent, and leave the intersector's error untouched —
the planning study measured that even a 4×-larger scale-adaptive offset
still fails 4/20000 spawns over the _naive_ intersector. The error must be
removed at its source first; the offset then guards a small, bounded
residual.

## Prior art consulted

- **pbrt-v4 §6.8 + §6.2.2** (Managing Rounding Error; Spheres): stable
  quadratic — closest-approach vector v = oc − b·d, discriminant as
  (r+|v|)(r−|v|), q-formula roots (q = −(b ± √disc) by sign of b, t₁ = c/q)
  — plus **reprojection** of the hit point onto the surface (rescale p−c by
  r/|p−c|), bounding residual error at γ₅|p| ≈ 2.5 ulps. Derived error
  bounds + offset-by-bound for spawned origins; ~1-ulp relative shortening
  for shadow rays.
- **Wächter & Binder, Ray Tracing Gems ch. 6** ("A Fast and Robust Method
  for Avoiding Self-Intersection"): scale-invariant origin offset — perturb
  each hit-point component by ±int_scale (256) _integer ulps_ along the
  normal, with an absolute fallback (float_scale = 2⁻¹⁶) for components
  below 1/32; tmin = 0 for spawned rays. Parameter-free across scene
  scales; production-standard (OptiX/DXR).
- **NVIDIA DXR self-intersection guidance (2023)**: recompute hit points
  from primitive data (not origin + t·d), offset by error bound projected on
  the normal, shorten connection rays relatively, identity-exclusion only
  for visibility rays.

## The decision (three parts)

### 1. Robust sphere intersection, both twins

`intersect_sphere` (geometry.wgsl **and** primitives.ts — twin discipline:
same formula in two precisions, reviewable side by side) becomes:

- stable quadratic: v = oc − b·d, disc = (r + |v|)(r − |v|), q-formula
  roots, far root via t₁ = c/q;
- **reprojection**: the returned position is re-scaled onto the sphere,
  `p = c + (p − c)·(r/|p − c|)`; the normal derives from the reprojected
  point.

Planning-study measurement (f32-emulated, the exact cornell camera → glass
sphere configuration, 20000 rays): |surface error| median/p99/max —
naive 3.8e-4 / 1.3e-3 / 1.8e-3 → stable 2.2e-5 / 9.0e-5 / 1.4e-4 →
**stable+reproject 3.1e-6 / 1.4e-5 / 2.7e-5** (the representational floor,
~2 ulps of |p|).

**Revision (experiment 008, mid-run):** the draft's "quads stay as they
are" was wrong, and the first acceptance scan caught it — with t_min no
longer masking sub-1e-3 hits, Möller–Trumbore's `origin + t·d` hit points
(absolute error ~t·ε, ~6.6e-5 at scene rays) defeated the offset's
_near-zero fallback_ (1.5e-5) on coordinate-plane quads, producing quad
phantoms at t ≈ 3.5e-6–2.6e-5. The fix is the triangle analog of the sphere
reprojection, straight from the same prior art: the hit point is computed
**from the barycentrics** (u·e₁ + v·e₂ + v₀, base vertex last), so each
component's error scales with the vertex coordinates entering it — a
coordinate-plane quad's plane-axis component is exact, and the fallback
dominates by construction. Known residual limitation, accepted and named: a
quad spanning large ± coordinates whose surface crosses a coordinate plane
would reintroduce the gap (no such geometry exists in the slice; pbrt's
full error bounds remain the priced upgrade).

### 2. A scale-invariant, f32-specified origin offset (the Euclidean occupant)

`propagator.offsetOrigin(position, normal)` — contract unchanged, the
Euclidean occupant's implementation replaced by the Wächter–Binder offset:
per-component ±256 integer ulps of the position along the normal, absolute
fallback 2⁻¹⁶·n for components with |x| < 1/32. At Cornell scale this
yields ~3.9e-3 (≈140× the fixed intersector's error floor); at any other
scene scale it stays proportionally safe — the constant-tweaking treadmill
ends.

**Precision policy (design/06):** the offset is **f32-specified** — both
sides compute it in f32 ulp space (fround discipline on the CPU, like the
wavelength map). Spawn origins are decision-adjacent geometry: a
side-dependent offset magnitude would fork paths structurally at every
epsilon-marginal comparand, which is the disease itself. This joins the
small f32-specified set deliberately; the CPU thereafter traces from the
f32-quantized origin (pure, deterministic, still its own f64 first attempt
everywhere else).

The per-component near-zero fallback is load-bearing here, not theoretical:
the dissected dark-pixel vertex sits at x ≈ −1.8e-5 on the x≈0 wall plane —
exactly the coordinate-plane case the fallback exists for.

### 3. Epsilon semantics retired, not renamed

- **Spawn and scene-walk t_min → 0** (pbrt semantics): the offset now owns
  self-escape entirely; a t_min constant that "usually helps" is the same
  hack in a different variable. This also stops masking legitimate
  sub-milliunit hits.
- **Shadow rays**: origin offset as above (both endpoints conceptually; the
  light endpoint is identity-excluded as today), and the far margin becomes
  **relative**: occluders count only below `distance·(1 − 1e-5)`.
  Sandwich argument at the scene's numbers: margin 4.3e-3 at the dissected
  431.8-unit shadow ray — ~28× above ulp-scale occluder-t error (~1.5e-4),
  ~12× below the thinnest real gap (the 0.05 light drop). The current
  _absolute_ 1e-3 margin is a scale accident that happens to work.
- ORIGIN_EPSILON the constant is deleted; nothing else may grow a new one
  without a doc.

## Interactions audited (the full epsilon-dependent surface)

- **R2's reconstruction seam** — **revised mid-experiment (008's second
  finding)**: the draft called shade-stage reprojection "optional"; the
  image tier proved otherwise (16% dark pixels on cornell/R2 — reconstructed
  `origin + t·d` positions defeated the near-zero offset branch on the
  coordinate-plane quads, exactly the quad-phantom mechanism relocated).
  Reconstruction is now **re-intersection of the known primitive** in
  shade_main: same origin, direction, and arithmetic as the intersect stage,
  so the result is bitwise its hit, barycentric accuracy included. Honors
  design/05's recoverability rule (records still carry only t + identity);
  `prim_normal` retired with it. No record growth.
- **Record position doubles as prev-vertex** (the emissive-MIS
  approximation, wavefront engines): offset grows 1e-3 → ~4e-3, keeping the
  effect relative (~2·offset/distance ≈ 2e-5). The comparator's annotated
  scale (SCALE_PDF_OFFSET_ORIGIN) is re-derived from the new magnitude.
- **Camera rays**: origin is not on any surface; t_min 0 is correct there
  too.
- **Parity manifests**: geometry mirror suite re-gates — the sphere cases'
  1.7e-3 measured bound should tighten to ~1e-5-class (a _stronger_ twin
  contract, gates updated with measured+margin); the offset function gets a
  **bit-exact tier** parity case (it is f32-specified integer manipulation).
  T_MIN constants in manifests follow the semantics change.
- **Default-scene hashes change — on purpose.** Stable-quadratic and
  reprojection arithmetic shift f64 results at the last-bits level and the
  offset changes path geometry outright. This is a documented re-baseline
  event (the hash gate's job is catching _accidents_; this is a decision).

## Alternatives rejected

- **Bump the flat epsilon** — fails the next scene scale in either
  direction; trades acne for leaks; leaves the intersector broken.
- **Same-primitive identity exclusion for spawn rays** — wrong for closed
  surfaces: the glass interior chord legitimately re-hits its own sphere
  (R2's hit queue depends on it). Retained only where it is already
  correct: the light in the shadow test.
- **Full pbrt interval-arithmetic error bounds** — rigor disproportionate
  to two analytic primitives; reprojection already achieves the ulp-scale
  floor the W-B model assumes. Named as the priced upgrade path if
  milestone 2's numerically-integrated geodesics need per-segment bounds.

## Acceptance (experiment 008, predictions to register before running)

1. Sphere parity re-measures at ~1e-5-class relative (from 1.7e-3), gates
   tightened accordingly.
2. Both 007 dissections re-run and **close**: the firefly pixel's five
   phantom vertices vanish (bounce-2 chords ≈ 140–154 units on both sides);
   the dark pixel's shadow ray clears on R2 (occluder margin moves from
   +7% of epsilon to decisively negative); scan mode shows all samples
   structurally agreeing.
3. Image tier: cornell-glass 96²/32spp max-rel collapses from 29 to
   arithmetic scale; cornell 96²/8spp R2 flipped-pixel count 1 → 0;
   mean-rel improves toward the ~1e-4 band (the R-ladder correctness gates
   re-run green with tightened flip counts).
4. Default-scene hashes re-baselined, recorded as such.
5. Microscope spot-check: an agreeing pixel still agrees (no new
   divergence class introduced).
