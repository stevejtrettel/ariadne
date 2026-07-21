# measure/ — the density algebra

Every sampled quantity in Ariadne carries its probability density, and
every density carries the measure it lives in — solid angle, area,
later volume, length, and discrete choice. This module is that
bookkeeping made structural: a tiny closed operation set, the only
place measure conversions exist.

## The mathematics

A density is a Radon–Nikodym derivative: p_ω = dP/dω is a different
function from p_A = dP/dA even when they describe the same random
point, and the two are related by the geometric Jacobian of the map
between the measures. For a point seen from x along a connection with
spreading s(ℓ) (Euclidean: ℓ²; the general case is |det A(ℓ)| of the
matrix Jacobi propagator — doc 00 §2), landing on a surface with tilt
|cos θ|:

    p_A = p_ω · |cos θ| / s(ℓ)        (solid-angle → area)
    p_ω = p_A · s(ℓ) / |cos θ|        (area → solid-angle)

The two factors have two different owners — spreading is the
propagator's, the cosine is the landed-on surface's — which is why
`Jacobian` values are minted only in propagator and geometry code
(doc 00 §8's split-spreading-from-tilt finding, enforced as a mint
discipline). MIS weights consume `ratio(a, b)` of same-measure
densities; that is the sole sanctioned comparison path.

## What the types do and do not enforce

`Density<M>` and `Jacobian<F,T>` are TypeScript brands: they police
*assignment* (you cannot pass an area density where a solid-angle
density is expected, or convert with a backwards Jacobian), which is
where MIS/BDPT measure bugs actually live. They do not police
*arithmetic* — brands are subtypes of `number`, so `a * b` compiles
and strips the brand. Closure is the type-aware lint rule of doc 02
§13 (an obligation doc 04 carries forward to land with the first
cross-module consumers). Two honest gaps are documented in
`measure.ts`: the Jacobian brand cannot carry its minting germ, and
whole-path products deliberately have no type (doc 02 §3).

## Contents

- `measure.ts` — the algebra: `Measure`, `Density`, `Jacobian`,
  `density`/`jacobian` (minting), `convert`, `ratio`.
- `decomposed.ts` — the measure *vocabulary*: `DecomposedMeasure`, one
  generic object for every random decision (doc 02 §3, design/11). A
  measure on X in its Lebesgue decomposition — atoms + curves + an
  absolutely-continuous part — sampled by a two-level draw (one selector
  uniform over all components + a within-component draw) and evaluated
  per component. **Scalar throughout** (a density is colourless); the
  spectral value that rides on a sampled point lives with the occupant
  (materials/, endpoints/), which is what keeps the referee value-blind.
  First caller: materials; emitter/sensor/wavelength/light-selection
  instances follow.
- `index.ts` — public surface.

Grows in place: `'volume' | 'length' | 'discrete'` join the union with
their occupants; the per-lane carrier migration at chromatic media is
a §15 ledger entry, not a union extension.
