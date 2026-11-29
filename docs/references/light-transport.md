# Light transport — bidirectional methods and the measurement equation

Sources consulted for design/09 (the light tracer) and its successors.
Convention as everywhere in references/: a source earns its line by being
used, and the use site cites back here.

- **Veach 1997, "Robust Monte Carlo Methods for Light Transport
  Simulation"** (PhD thesis, Stanford) — chapter 4: the measurement
  equation, importance W_e as an emitted quantity symmetric to radiance,
  and the (s,t) family of bidirectional sampling strategies that places
  our NEE at s = 1 and the light tracer at t = 1. The taxonomy design/09
  uses to argue the light tracer is the minimal second occupant.
  https://graphics.stanford.edu/papers/veach_thesis/

- **pbrt, "The Path-Space Measurement Equation"** (3rd ed. §16.1) —
  particle tracing: emission sampling (position pdf × direction pdf, the
  initial weight), throughput accumulation, and splatting via camera
  importance with visibility. Consulted for estimator _structure_; our
  W_e is re-derived against Ariadne's film-average-radiance convention in
  design/09 (pbrt's carries lens-area and filter normalizations we do not
  have), so the constant is ours and the cornell-blocks equality gate
  tests the derivation.
  https://pbr-book.org/3ed-2018/Light_Transport_III_Bidirectional_Methods/The_Path-Space_Measurement_Equation

- **pbrt, perspective-camera importance** (§6.4.7 / §16.1.2) — the cos⁴
  and film-area factors in W_e for perspective cameras; the sanity model
  our fl²/(A_j·cos³θ) film-average form was checked against (the exponent
  differs by one cosine because our convention averages radiance over the
  pixel footprint rather than integrating irradiance over a lens).

- **pbrt, "Non-symmetric Scattering"** (3rd ed. §16.1.3) — why BSDFs need
  a transport-mode flag when tracing from the light: the adjoint form
  f\*(ωo → ωi) = f(ωi → ωo), the η² radiance-compression factor at
  refractive boundaries (the factor our Dielectric's transmit weight
  already carries in radiance mode), and the shading-normal correction.
  Design/09 originally deferred this distinction because complete glass
  enter/exit factors cancel at its supported connections. The single-interface
  review in [design/11](../design/11-single-interface-transport.md) now derives
  the required radiance/power distinction directly and exposes the current
  light-tracer error, now corrected in both CPU and GPU. That review states
  a precise kernel duality instead of
  treating an unspecified adjoint as a material or BDPT contract.
  https://pbr-book.org/3ed-2018/Light_Transport_III_Bidirectional_Methods/The_Path-Space_Measurement_Equation

- **Mitsuba 3, `perspective.cpp`** (`sample_direction` / `importance`) —
  the production cross-check for our derived W_e: connecting a scene
  point to the pinhole returns importance · 1/d² with importance =
  (1/A′) · cos⁻³θ, A′ the film area at unit focal distance (so
  fl²/A_film · cos⁻³θ in our variables). Confirms the cos³ exponent of
  design/09's derivation and pins the normalization to the _whole-film_
  area — the input to the estimator-convention audit (the W·H
  bookkeeping between the splat constant and the film's wave counting).
  https://github.com/mitsuba-renderer/mitsuba3/blob/master/src/sensors/perspective.cpp

- **Mitsuba 3, `ptracer`** (adjoint particle tracer plugin) — structural
  corroboration of the estimator: sample an emitter ray, random-walk,
  connect every interaction to the sensor via `sample_direction`, splat
  through the film's contended accumulator. Follows Veach appendix 4.A
  (I = ⟨Le, Wi⟩); consulted for shape, not constants.
  https://mitsuba.readthedocs.io/en/stable/src/generated/plugins_integrators.html
