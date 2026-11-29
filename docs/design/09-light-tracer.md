# 09 — The light tracer: the second occupant of path construction

**Status:** Accepted and implemented (2026-07-18 — drafted, revised in
planning review (the A_film estimator normalization, the transport-mode
dormancy note, the P7 film-splat commission), and built the same day:
both occupants shipped and gated by experiment 009, all four acceptance
items met). Deliberately sequenced
_before_ the milestone-1 architecture document: the tracing-strategy
abstraction currently has one occupant (unidirectional path tracing with
NEE), and the project's governing rule — contracts finalized against a
second occupant, accretion audited at second-occupant moments (design/00) —
applies to the architecture itself. Full BDPT is deliberately **not** this
document (see Boundaries).

## What we have, precisely, and why it is one-and-a-half buckets

The current estimator traces from the camera and, at every continuous
vertex, combines two sampling techniques by MIS: the BSDF-sampled
continuation that may hit the emitter, and the NEE connection to a sampled
light point. In Veach's (s,t) taxonomy these are the t-complete strategies
with s ∈ {0, 1}: NEE **is already a bidirectional connection** with a
length-one light subpath. The light tracer adds the mirror family — light
subpaths of any length, each vertex connected to the camera (t = 1) — the
smallest occupant that is genuinely different rather than a subset.

## Why a second occupant before the architecture document

Three load-bearing assumptions the current architecture would silently
enshrine, each of which light tracing forces into the open:

1. **Film ownership.** "One in-flight path owns its pixel — plain
   read-add-store, no contention" is a stated invariant (docs/overview/02,
   scene-common.wgsl). Light paths splat to pixels _discovered at
   connection time_: the film becomes a contended accumulator. This is a
   platform question with real alternatives (see the commissioned probe).
2. **Sample addressing.** Design/01's blocks are per-camera-bounce. A light
   subpath needs its own replayable axes.
3. **Record identity.** The design/05 record carries `pixel` as identity.
   A light-path record's "pixel" is an output, not an identity; its
   identity is a path slot.

## The mathematics

### Measurement equation and the estimator convention

Pixel j's value in the existing renderer is film-average incoming radiance:
I_j = (1/A_j) ∫_{A_j} L_in(x_f) dA_f, with A_j = A_film/(W·H) — the PT
estimator samples x_f uniformly in the pixel and averages L. The light
tracer estimates the _same_ I_j from the other end (pbrt §16.1, Veach ch.
4: emission and measurement are interchangeable; W_e is the camera's
emitted importance).

### The splat formula (derived for our camera, not imported)

Our pinhole puts the film plane at distance `fl` along `forward` with
physical size `filmWidth × filmHeight` (endpoints/camera.ts). For a film
area element at angle θ from forward: dA_f = (fl²/cos³θ) dω, and a scene
vertex v at distance d along ω contributes dω = cosθ_v dA_v / d². Change
variables twice in the measurement equation:

    I_j = (1/A_j) ∫ L(v→o) · V(v,o) · [x_f(v) ∈ pixel j]
              · (fl² / cos³θ) · (cosθ_v / d²) dA_v

That 1/A_j is the pixel average, and it must be applied exactly once —
split between the splat constant and the path-count divisor, not paid in
both. A wave traces one light path per slot, W·H in all, and every path
is a sample of _every_ pixel's integral (zero where it misses): the
unbiased divisor is the total path count (W·H)·waves. Folding the
1/(W·H) into the constant replaces A_j by A_film and leaves the film
dividing by waves alone (decision 3's "+1 spp per wave"). So a
light-path vertex v with sampled-power weight β splats, to the pixel
containing x_f(v):

    splat = β · f_s(v; ω_in → ω_{v→o}) · cosθ_v · V(v,o)
              · fl² / (A_film · d² · cos³θ)

per spectral lane, then the wavelength-pdf division and CIE conversion
exactly as in PT. The factor fl²/(A_film·cos³θ) is the pinhole
importance W_e in our film-average convention — a property of the camera
alone, with no pixel-grid knowledge; the grid enters only through which
bucket a splat lands in. Derived, so the equality gate below tests the
derivation, not a transplanted constant — and independently
cross-checked: Mitsuba's perspective sensor returns exactly
(fl²/A_film)·cos⁻³θ·d⁻² for a point-to-pinhole connection
(references/light-transport.md). Two consequences recorded so they stay
recorded: pairing 1/A_j with per-wave counting would apply W·H twice —
detectable as an image that brightens 4× when resolution doubles; and
"divide by waves" equals "divide by total paths" only because decision 2
sets paths-per-wave = W·H — if slot count ever decouples from
resolution, the total-path divisor is the durable form. The film-point
inverse map (ω → sx, sy → pixel) is the exact inverse of `generateRay`'s
forward map and lives beside it.

### Emission sampling and the initial throughput

Position: uniform by area on the (single, one-sided) quad light — the
existing `sampleQuadArea`, p_A = 1/A. Direction: cosine-weighted on the
front hemisphere — the existing polar map, p_ω = cosθ₀/π. The
sampled-power weight after the emission vertex is

    β₁ = Le · cosθ₀ / (p_A · p_ω) = π · A · Le

— closed form for the diffuse quad; the code keeps the general bookkeeping
(the estimator shape survives the next light type). The emission vertex
itself also connects (the camera sees the emitter directly):
splat₀ = Le · cosθ_v · V · fl² / (A_film · d² · cos³θ · p_A) with Le
one-sided.
Subsequent bounces use the shared material contract in forward-power mode,
dividing scattering density by sampling density, or atomic scattering mass
by sampling probability. Camera paths request radiance mode instead.
[Design/11](11-single-interface-transport.md) derives the distinction and
records the implementation and acceptance tests.

### What pure light tracing cannot render (expected, not a bug)

A connection requires evaluating f_s toward the camera, so a **delta vertex
cannot connect**: every path whose camera-adjacent vertex is specular —
the mirror sphere's reflections, the view _through_ the glass — is
unreachable by t = 1 strategies. Mirror-image of PT's caustic weakness:

| path family                     | PT + NEE   | light tracer |
| ------------------------------- | ---------- | ------------ |
| diffuse transport (all-diffuse) | ✓          | ✓ (same I_j) |
| caustics (light→glass→diffuse)  | slow (006) | **fast**     |
| specular seen by camera         | ✓          | black        |
| directly viewed emitter         | ✓          | ✓            |

**Verification consequence:** the equality gate lives on `cornell-blocks`
(all-diffuse): PT and LT are then estimators of the _same_ integral and
must converge to the same image — a cross-check orthogonal to the twin
bridge (two estimators of one integral, versus two implementations of one
estimator). A tighter low-variance anchor: depth-limited LT vs
direct-lighting-only PT on the same scene. The sphere scenes demonstrate
the complementarity and are compared qualitatively only.

## The decisions

1. **The base axis block becomes the endpoint block** (design/01 amendment,
   no renumbering): a path's first axes sample its _originating endpoint_.
   Camera paths read them as film jitter + lens; light paths read the same
   axes as emission position (u,v) + emission direction (u,v). Semantic
   aliases (`EmissionPosU = FilmX`, …) documented in dimensions.ts;
   `SampleStream` gains `emissionPosition()` / `emissionDirection()`.
   Per-bounce slots are unchanged (BSDF + roulette; the NEE slots idle —
   light paths sample no lights).
2. **Light-path identity is a virtual slot grid**: `SampleKey` unchanged,
   with (pixelX, pixelY) reinterpreted as a slot index over the same W×H
   grid — one light path per slot per wave. Replay, seeds, the microscope's
   transcription identity, and the GPU dispatch shape all carry over
   verbatim; "pixel" in the _record_ becomes slot identity (same lanes, new
   reading — the design/05 note).
3. **Film semantics split accumulation from counting.** CPU: `Film.splat`
   keeps count-per-splat for PT; LT uses an uncounted deposit plus a
   per-wave count increment for all pixels (one wave = +1 spp everywhere —
   valid precisely because decision 2 sets paths-per-wave = W·H; the math
   section records the durable total-path form). GPU: the film becomes a
   contended accumulator, and the hotspot irony is structural — a caustic
   _is_ many light paths focused onto few pixels, so contention peaks
   exactly where the light tracer earns its living. **The atomic idiom is
   a commissioned probe, not a guess**: P7, `probes/p7-film-splat`
   (renamed — design/02 already owns P6 for append contention).
   - _Candidates._ (a) CAS-loop f32 add (bitcast +
     `atomicCompareExchangeWeak`): exact and portable, but retries
     snowball under contention — storage atomics serialize per cache
     line. (b) Fixed-point u32 `atomicAdd`: quantized splats, hardware
     add, no retry — and integer addition is order-independent, so the
     accumulated film is bit-reproducible across runs, the only candidate
     with that property and the one the twin discipline prizes; the
     quantum scale and the per-wave resolve pass (which also bounds
     overflow) are part of the design. (c) = (b) + subgroup
     pre-aggregation (feature-gated): same-pixel splats merge within a
     subgroup before one atomic — up to ~32× hotspot relief. Baseline:
     contention-free owned-slot writes, pricing the atomic tax. Raster
     additive blending (`float32-blendable` point splats through the
     blend units) is a named fallback, built only if every compute idiom
     fails the bar — it drags a render pipeline into a compute-only
     engine. Per-workgroup binning is struck: the film exceeds workgroup
     memory and splats have no locality, so it means sort machinery for
     an unproven problem.
   - _Workloads._ pcg4d-generated splat streams a CPU oracle regenerates
     exactly (the P3 pattern): uniform over the film, and hotspot(p) —
     probability p into a small disc, p swept 0.01 → 1 for the contention
     curve. Phase 2, once the reference occupant exists: a replayed real
     stream recorded from CPU LT on cornell-glass — realistic contention
     measured, not modeled.
   - _Measured._ Throughput (aggregate-K, medians, device-stamped — the
     design/02 rules); correctness against f64 CPU accumulation of the
     identical stream (catches lost updates and quantization alike);
     determinism (bytewise diff of two identical runs — fixed point must
     be bit-equal, float spread quantified); for fixed point, error and
     overflow headroom vs quantum scale.
   - _Decision rule, registered before any run._ Correctness failures are
     out. Among survivors within ~15% of the fastest at realistic
     contention, deterministic beats fast: CAS wins only by a substantial
     margin and only if fixed-point quantization measurably threatens the
     twin gate. Registered prediction: at wave scale (~10⁶ splats; P4/P5
     price 2²⁰-item passes at 1–7 ms) no candidate dominates frame time,
     and determinism decides for fixed point.

   The choice is made from P7's numbers in the build phase, after the
   reference occupant (whose recorded splat stream P7 replays).
   **Measured 2026-07-18 (experiment 009 part B): fixed-point u32 with
   per-wave resolve adopted** — fastest at realistic contention (1.8× over
   CAS on the replayed cornell-glass stream), essentially flat across the
   contention sweep where CAS cliffs 126×-to-unusable, bit-reproducible in
   every cell. Quantum scale 2¹⁶ default; subgroup pre-aggregation and CAS
   default-deferred with named triggers; the registered decision rule never
   needed its determinism-beats-fast clause.

4. **The camera becomes a connectable endpoint**: `endpoints/camera.ts`
   (and WGSL twin) gain the film-point inverse map and the importance
   evaluation of the derivation above — the endpoint interface growing
   toward what the architecture document will name.
5. **Reference occupant first**: `src/reference/light-tracer.ts`, naive
   f64, same SampleStream/propagator/materials vocabulary, no NEE, no MIS —
   the pure t = 1 estimator. Gated by the cornell-blocks equality check
   against the existing integrator before any GPU work.
6. **Engine occupant second**: an R1-shape light wavefront — emission
   raygen → fused bounce kernel (intersect, connect-to-camera with
   visibility ray and film splat, BSDF-sample, roulette, append). Reuses
   PATH_RECORD, the queue machinery, and the robust-offset discipline
   (design/08) unchanged. _Implemented 2026-07-18
   (engine/light-wavefront.{ts,wgsl}, the P7 fixed-point film at 2¹⁶,
   per-wave resolve; twins-page light mode). Gated by experiment 009
   parts C–D. The BSDF-extension branches deliberately mirror
   wavefront-shade's rather than sharing code — the accretion audit's
   named question._

## Boundaries (named deferrals)

- **No MIS combination of PT and LT.** That is BDPT's vertex-connection
  weighting — a different document, deliberately after the architecture
  doc, for which this occupant and the existing one are the two halves.
  Trigger: when caustic-heavy scenes make neither pure strategy acceptable
  alone.
- **No photon/VCM variants**; same trigger family, further out.
- **Transport convention — deferral superseded by the 2026-10-03 review.**
  The original light tracer carried a sampled-power weight but applied the
  dielectric's camera-radiance transmission factor. In the original scene,
  the light and connectable vertices are outside the closed glass sphere;
  complete enter/exit factors cancel at connections. This explains why that
  scene does not expose the error. It does not establish a general material
  contract. Intermediate roulette probabilities can still differ, with
  survival compensation preserving the mean. Single-interface tests exposed that incorrect weight directly. Both CPU
  and GPU now request the correct forward-power coefficient. See
  [design/11](11-single-interface-transport.md) for the derivation, explicit
  transport convention, and passing acceptance tests. The Lambertian
  connection formula is unchanged. Shading normals and rough transmission
  remain separate future work.
- **Light-path microscope transcripts**: the PathObserver seam extends
  naturally (slot identity makes transcription well-defined) but is not
  built now; noted as the microscope's second-occupant moment.
  _Superseded 2026-07-18 (annotation added 2026-10-03): built under
  design/07's amendment, "The second occupant: light paths, and the
  path-record vocabulary" — `LightMicroscope` over the shared path-record
  schema and the GPU light trace; acceptance met in experiment 009 part E._
- The second scene light, light selection (the idle LightSelect axis), and
  non-diffuse emission all stay out until a scene demands them.

## Prior art

- Veach's thesis ch. 4 (the measurement equation, importance as emitted
  quantity) — the mathematical frame.
- pbrt §16.1 "The Path-Space Measurement Equation" (particle tracing,
  splatting via W_e, the interchangeability argument);
  camera importance for perspective cameras (§6.4.7 / 16.1.2) — consulted
  for structure; our W_e is derived against our own film-average
  convention rather than transplanted (the conventions differ by lens-area
  and filter normalizations).
- Mitsuba 3's perspective sensor (`sample_direction`/`importance`) and
  `ptracer` plugin — the production cross-check that pinned the
  importance normalization to the whole-film area (A_film, not A_j) and
  confirmed the cos³ exponent; structural corroboration of the
  connect-every-vertex-and-splat estimator.
- docs/references/light-transport.md records the sources with the usual
  earned-their-place annotations.

## Acceptance (experiment 009, predictions registered before the runs)

1. **Equality gate**: cornell-blocks, CPU LT vs CPU PT at matched spp —
   meanY ratio → 1 within Monte Carlo error (quantified bound registered
   with the experiment); the depth-limited anchor agrees tightly.
   _Met 2026-07-18: ratio 0.974 at the registered budget (5% bound),
   1.0008 at 4× — experiment 009 part A._
2. **Twin gate**: GPU LT vs CPU LT, same seed — same-seed agreement at the
   post-design/08 scale (~1e-6 mean rel), zero dark/hot anomalies not
   attributable to registered strategy asymmetries.
   _Met 2026-07-18 with an audited miss on the scale (experiment 009 part
   C): bridges 2e-7 (ball) / 2.4e-5 (blocks) / 1.8e-4 (glass), every
   residual attributed (the new pixel-bin fork class; quantization floor
   measured at 3.6e-7; mass conserved ~1e-7), darkFraction 0 — and the
   GPU film is **bit-reproducible across runs**, the fixed-point idiom's
   promise held at system level._
3. **Complementarity demonstrated**: the glass caustic resolves at low spp
   where 006 documented PT's weakness; the mirror sphere is black in pure
   LT (documented expected asymmetry).
   _Met 2026-07-18 (experiment 009 part D): crisp caustic pools at 24
   waves vs PT's firefly field at 24 spp, both spheres black in LT._
4. **P7 measured** (after the reference occupant, whose replayed splat
   stream it consumes) and the film idiom chosen by the registered rule.
   _Done 2026-07-18: fixed-point u32 + per-wave resolve — experiment 009
   part B, prediction audit included._
5. All existing suites and gates untouched (PT paths do not change — the
   endpoint-block amendment renumbers nothing).

## Uniform-emitter normalization check (2026-10-03)

The independent answer is radiance, not a comparison between two tracers:
a plane emitting constant radiance `Le` and filling the view must give
`Le` at every pixel. This is the camera's film-average-radiance convention;
it is not a model of irradiance on a physical sensor behind a finite lens.

For a plane perpendicular to the camera axis at distance `z`, the visible
rectangle has area `A = A_film z² / fl²`. At an off-axis point,
`d = z / cosθ` and `cosθ_v = cosθ`. Substitution into the emitter connection
gives

```
Le · cosθ · fl² / (A_film · cos³θ · d² · (1/A)) = Le.
```

Thus one uniform-area sample in each pixel's projected rectangle makes an
exact light wave: every pixel receives `Le`. Ordinary random light waves
have noisy pixel occupancy, but their whole-image mean is exactly `Le`
when every sampled emitter point lies in frame. Enlarging the emitter by
two in each dimension changes the one-pixel estimator to `4 Le` with
probability `1/4`, zero otherwise. Missed connections must still count.

`tests/reference/camera-normalization.test.ts` checks these predictions
through both CPU tracers at distances 0.5, 2, and 32, narrow and wide fields
of view, multiple resolutions, and off-center samples throughout the image.
The full render loops also check resolution and sample-count normalization,
using a constant test sensor response to eliminate wavelength noise.
All 15 tests pass. Temporary changes to the cosine exponent and wave count
both make this suite fail; those changes were restored.

A local WebGPU check also ran R0, R1, R2, and LT on three configurations
(1×1 at distance 0.5, 7×5 at 2, 8×6 at 32), seven samples/waves each.
All recovered mean radiance 2, all pixels counted seven samples/waves, and
LT matched CPU pixel occupancy with the same seed. Maximum absolute pixel
error against the CPU result was below `1e-5`; no GPU validation errors.
These checks establish direct-emitter normalization in Euclidean space.
They do not establish finite-aperture, filtered-film, or non-Euclidean
camera behavior. No production normalization formula changed.

## One diffuse reflection check (2026-10-03)

A square emitter at `z = h` illuminates a parallel Lambertian receiver at
`z = 0`. The camera sits between the planes and faces the receiver. The
emitter reflects nothing, so every nonzero image contribution contains
exactly one reflection. The independent target at receiver point `(x,y)` is

```
L(x,y) = (rho Le / pi) integral_light h² / (h² + (s-x)² + (t-y)²)² ds dt.
```

The kernel contains the source cosine, receiver cosine, and inverse-square
distance. The test computes this integral in closed form using
`div((u,v)/(h²+u²+v²)) = 2h²/(h²+u²+v²)²` and integrating the four boundary
edges. Pixel values are averages of this function over the receiver patch
seen by each pixel; Gauss quadrature refinement checks their accuracy.

`tests/reference/diffuse-reflection.test.ts` checks two estimator routes:

- Camera tracing: deterministically integrate next-event contributions
  with the uniform-area source law, and BSDF-hit contributions with the
  cosine-direction law pulled back to source area. Their sum agrees with
  the independent answer within `2e-5` absolute, allowing for ray-origin
  offsets. Both strategies contribute; omitting either is not this test.
- Light tracing: every sampled path landing in the visible receiver patch
  contributes `rho Le A_light / A_view`. The incident angular law is
  already in the emitted power packet; the outgoing diffuse cosine and
  camera geometry cancel to `1/A_view`. The test varies incidence, viewing
  angle, camera distance, and albedo, including zero reflectance.

The real CPU render loops also pass per-pixel checks against the independent
answer at 3×3 and 16,384 samples/waves, with separate seeds. The camera
uses two hit iterations to include both receiver NEE and the competing
emitter hit; this still measures only one reflection. Test-only changes
adding an extra diffuse cosine or counting both camera strategies at full
weight each cause failures and were restored. All nine new tests pass.

The WebGPU check used the same fixture at 3×3 and 1,024 samples/waves on
Apple Metal 3, Chrome 154. R0/R1/R2 agreed with the CPU within `4.2e-7`
absolute per pixel; LT within `3.3e-6`. The predicted whole-image mean was
`0.1964500`; camera renders gave approximately `0.1965489`, LT `0.1976299`.
All pixel counts were correct and there were no GPU validation errors.
This establishes this unoccluded, planar, single-reflection case; it does
not establish general MIS correctness or depth-limit semantics. Production
transport formulas were unchanged.
