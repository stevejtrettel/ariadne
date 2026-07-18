# 003 — Spectral twin parity, and the FMA-contraction question

**Date / device:** prediction registered 2026-07-17 before the run; results
appended same day from the primary dev machine (device row in results).
**Code:** `src/spectral/spectral.wgsl` (the twin), `src/spectral/mirror.ts`
(the manifest), `src/probes/harness/parity.ts` (the generic tiered runner) —
run from `/probes.html`, "Parity — spectral twin".
**Feeds:** `docs/design/06-cpu-gpu-twin.md` (verification tiers; the measured
status of the bit-identical-wavelength convention).

## Question

Is the f32-specified wavelength map bit-identical between `Math.fround`-
disciplined TypeScript and compiled WGSL on our device tier — i.e., does the
implementation contract float expressions into FMAs in a way that breaks the
last ulp — and do the tolerance-tier spectral functions (tabulated spectrum
eval, CIE lookup) sit within their gates?

## Prediction

Written before running. **Bit-exact**: Tint/Metal will not contract
`LAMBDA_MIN + u * LAMBDA_RANGE` (and the rotation arithmetic) across our
statement boundaries in a way that differs from fround-by-fround evaluation —
the wavelength cases pass with zero mismatches over ~74k samples including
full-mantissa-diversity inputs. If wrong, deviations are ≤ 1 ulp and the
design/04 convention degrades to a documented ulp bound (all current λ
consumers are continuous; no correctness impact — but the measured truth gets
recorded either way). The tolerance cases (pdf sum @1e-6, spectrum/CIE @1e-5
scaled) pass with observed maxima well under their gates, dominated by the
f32 rounding of table data on upload (~1e-7 relative).

## Method

The parity runner (design/06's "obligations are data" pattern): each case
supplies a WGSL `apply` wrapper, a deterministic input grid, and CPU truths;
the runner assembles library + wrapper, poisons the output buffer with NaN
(experiment-000 lesson), dispatches, reads back, and compares per tier —
bitwise for `exact` (reporting max ulp distance on failure), scaled relative
error for `relative` (reporting the observed maximum always). Wavelength
grid: all 65536 16-bit-grained unit samples + 8192 pcg4d-derived 24-bit
samples + endpoint neighborhood (the closed-domain λ=830 case included).
Spectrum grid: knots, midpoints, off-grid, out-of-domain clamps, for all four
measured tables; CIE likewise.

## Results

**Device row 1** — 2026-07-17, Apple silicon (`apple metal-3`), HeadlessChrome
150.0.0.0, macOS; run headless via
`chrome --headless=new --enable-unsafe-webgpu --enable-logging=stderr <dev-server>/probes.html?autorun=Parity`.

| case                                | cases       | as registered | measured                                           |
| ----------------------------------- | ----------- | ------------- | -------------------------------------------------- |
| `hero_wavelength`                   | 73,732      | exact         | **FAIL as exact**: 1,439 mismatches, max **1 ulp** |
| `hero_wavelength` + bitcast barrier | 73,732      | exact (diag.) | **FAIL — identical**: same 1,439, same first index |
| `path_wavelengths`                  | 73,732 (×4) | exact         | **FAIL as exact**: 32,750 values, max **2 ulp**    |
| `wavelength_pdf_sum`                | 73,732      | rel ≤ 1e-6    | PASS, max rel 2.695e-10                            |
| `spectrum_at` (4 measured tables)   | 3,424       | rel ≤ 1e-5    | PASS, max rel 1.017e-6                             |
| `cie_at` (1 nm observer)            | 856         | rel ≤ 1e-5    | PASS, max rel 9.804e-7                             |

Texture of the failures: the first mismatch sits exactly at the boundary
where the fine-grained (24-bit-mantissa) inputs begin — the 65,536
16-bit-grained samples all matched; ~18% of the full-mantissa samples differ
by 1 ulp. The suite now gates these functions at the measured bounds
(tier `ulp`, ≤1 for hero, ≤2 for the rotation), and the diagnostic case is
removed (recorded here; a standing FAIL would pollute future runs).

## Findings

All **real-workload tier** (this is the shipped twin, measured, on device
row 1):

1. **The wavelength map is not bit-exact CPU/GPU: it is a bounded-ulp twin**
   (≤1 ulp hero, ≤2 ulp after rotation). Design/04's bit-identical-wavelength
   convention is downgraded to its pre-registered fallback: an f32-specified
   map with a _measured, gated_ ulp bound. No correctness impact: every λ
   consumer is continuous, and stochastic decisions consume raw sample values
   (integer-derived, bit-exact by P1).
2. **The mechanism is consistent with FMA/fast-math evaluation but
   unconfirmed:** a bitcast round-trip barrier produced the _identical_
   mismatch set — either the implementation legally fuses through it under
   fast-math or the mechanism is elsewhere. Not worth deeper pursuit at a
   1–2 ulp bound; recorded so nobody retries the barrier trick expecting
   magic.
3. **Prediction audit: wrong.** Bit-exactness was predicted; the fallback
   posture absorbed the miss precisely because it was written down first.
4. The tolerance twins sit 1–4 orders of magnitude inside their gates; the
   dominant error source is f32 quantization of table data on upload, as
   predicted.

## Follow-ups

- Phase-2 twins (geometry, propagator, materials, endpoints) reuse the runner
  unchanged; their gates start at rel 1e-5 with observed maxima reported.
- The ulp bounds are **per-device measurements**: re-run on any new device
  tier (the bound, not bit-exactness, is the portable contract).
- The headless recipe now lives in `src/probes/README.md`.
