# 11 — Materials: the decomposed scattering measure

**Status:** Proposed (2026-07-21, written at the owner's direction after the
Stage-2 materials walkthrough; awaiting the owner's read; the code follows on
approval, per doc 04 §7's "design argued in a doc before code"). This document
settles the Stage-2 **materials** thread and the **`DecomposedMeasure` object**
that materials first instantiate (doc 02 §3's amendment: it "lands in code at
the top of stage 2 with its first instances"). It builds on doc 02 §3/§6 and
doc 05 §3 — the reviewed interface layer — and fills in the seams they named;
it does not reopen them, with one flagged exception (§7, the `TransportMode`
naming, refined here with the owner's approval on record).

The governing discipline (design/00): the *mathematics* is made general on day
one — one measure object for every random decision — while *machinery* waits
for its trigger. Here the generality is cheap and load-bearing: the same object
serves materials now and emitters, wavelengths, and media later, so it is built
general once. What is not yet exercised (curves; dispersion; reverse densities)
is present as a named, empty seam, not built (§10).

---

## 0. What this document settles, and the two modules it touches

"Materials" is two pieces of work, in two modules:

1. **`measure/` grows** from the density algebra (doc 02 §3, built stage 1) to
   the **measure vocabulary**: the generic `DecomposedMeasure` object and its
   generic referee. This is a foundation used far beyond materials.
2. **`materials/` instantiates it** on directions, as the chart-local
   scattering contract, with `TransportMode` live — diffuse, mirror, dielectric.

The decisions below, in order: the general object (§1); how it is sampled (§2)
and evaluated (§3); the scalar-measure / spectral-value layering (§4); the
`Material` contract in the local frame (§5); the three occupants (§6); the
`TransportMode` convention (§7); the referee and witness battery (§8); the GPU
twin's status (§9); and what is deliberately deferred (§10).

## 1. The general object: `DecomposedMeasure`

A measure on a space `X` against a reference measure `m`, presented in its
**Lebesgue decomposition** (doc 02 §3): finitely many **atoms**, finitely many
**curves** with arclength densities, and an **absolutely-continuous** part
given by its density against `m`. The **carrier hypothesis** bounds it: nothing
wilder — no fractal or otherwise-non-rectifiable singular support (physically
unrealizable; stated so the decomposition is exhaustive).

```ts
export type Component = 'atom' | 'curve' | 'smooth';
  // the three stratum letters, with 0 / 1 / 2 free dimensions (doc 02 §6).

export interface Atom<X> {
  readonly point: X;      // the delta's location in X
  readonly mass: number;  // its measure — a pure (dimensionless) selection weight
}

export interface Curve<X> {
  readonly mass: number;                       // ∫ arclength density over the curve
  sample(uArc: number): CurvePoint<X>;         // arclength-parameterized draw
  // membership / re-solve for foreign-density evaluation is pinned to the first
  // curve-supported occupant (doc 02 §15) — declared here, not built (§10).
}

export interface DecomposedMeasure<X, M extends Measure> {
  readonly atoms: readonly Atom<X>[];
  readonly curves: readonly Curve<X>[];
  /** The AC part's density against m at x — the Radon–Nikodym derivative —
   * or null when the AC part is the zero measure (⇒ this occupant is delta;
   * §3). Foreign continuous points evaluate here and only here. */
  density(x: X): Density<M> | null;
  /** Draw from the whole measure (§2). */
  sample(uSelect: number, uWithin: readonly number[]): DecomposedSample<X, M>;
}
```

`DecomposedMeasure` lives in **`measure/`** — it is the density algebra grown
up, and (§4) it is deliberately kept below `spectral/` in the import DAG.

**The census that earns the generality** (doc 02 §3, verified against the
present occupants and the model's named future ones):

| Instance | `X` | `m` | Present shape |
|---|---|---|---|
| material scattering | directions (`LocalDir`) | solid angle | atoms and/or AC (§6) |
| emitter/sensor position | surface \| curve \| point | area \| length \| discrete | area light = AC; point = atom |
| emitter/sensor direction | directions | solid angle | area = AC; laser = atom |
| wavelength selection | nm | length (nm) | AC (the stage-1 `SpectralDistribution`) |
| light selection | a finite index set | discrete | pure atoms |
| medium free-flight *(later)* | distance | length | atom at `t_surface` + AC collision |

Five present instances, so the object is not speculative generality — it is the
shared vocabulary doc 05 §3 identified ("a material's scattering measure and an
emitter's emission measure are the *same object*"). Materials is simply its
first caller.

## 2. Sampling a decomposed measure: the two-level draw

Sampling any mixture measure is forced to be two levels, and this is exactly
the per-bounce axis budget the sampling system already reserves
(`BsdfLobe`/`BsdfU`/`BsdfV`, `dimensions.ts`):

1. **Component selector** — one uniform (`uSelect`, axis `BsdfLobe`) walks the
   cumulative masses over *all* components at once — every atom, every curve,
   and the AC part as one lump — and picks one. A single uniform suffices to
   select among any finite number of components; there is never one axis per
   atom. The leftover mass `1 − Σ(all masses)`, if any, is the **absorption /
   termination** outcome (a lossy material scatters with probability `< 1`).
2. **Within the chosen component** — sampled from `uWithin`:
   - **atom**: nothing to draw; the point is fixed. 0 dimensions.
   - **curve**: one arclength parameter. 1 dimension (`BsdfU`).
   - **AC / smooth**: a point in `X`; for directions that is a 2-manifold. 2
     dimensions (`BsdfU`, `BsdfV`).

For `X = directions` the maximum within-dimension is 2 — which is precisely why
`BOUNCE_STRIDE` reserved `BsdfLobe` + `BsdfU` + `BsdfV` as *1 selector + 2
within*. The fit is structural, not lucky. Each instance declares its
within-dimension; the estimator feeds the reserved axes.

```ts
export interface DecomposedSample<X, M extends Measure> {
  readonly component: Component;      // the letter of the stratum word (doc 02 §6)
  readonly index: number;            // which atom / curve (0 for 'smooth')
  readonly point: X;                 // the sampled point
  /** pdf at `point` for 'smooth'/'curve'; null for 'atom' — a delta carries no
   * fictional density (doc 02 §1, principle: deltas are categorical). */
  readonly pdf: Density<M> | null;
  readonly selectProb: number;       // P(this component was selected) = mass / totalMass ... see §6
}
```

**`sample` marks its component** — the returned `Component` is the *letter*
from which the path's stratum-signature *word* is later spelled (doc 02 §6).
That marking is the entire reason the material-level "delta flag" can be a
derivation rather than a stored boolean (§3).

## 3. Evaluating: the AC part only, and delta as a computed fact

`density(x)` answers the foreign-point question NEE/MIS ask — "with what density
would you have sampled this direction?" — and it answers from the **AC part
only**. A foreign *continuous* direction has probability zero of landing exactly
on an atom or a curve, so those components evaluate to the honest zero; the
real answer is the AC density, or `null` when the AC part is the zero measure.

Two derivations replace conventions (doc 02 §6):

- **Delta-ness is computed, not declared.** An occupant is delta exactly when
  `density(·) ≡ null` — i.e. its measure is purely atoms (+ curves). The mirror
  and dielectric are delta *because their AC part is the zero measure*, not
  because a boolean says so. A convenience predicate `isDelta = atoms.length >
  0 && ac is zero` may be exposed, but it is derived.
- **Purely-singular sampling is derived**, not special-cased: draw a component
  by its masses (§2), and for a delta occupant that is all of it.

## 4. The layering: scalar measure, spectral value

This is the load-bearing split, and it is partly *forced* by the DAG, not only
chosen.

At a scattering vertex there are two quantities with different jobs:

- **The measure (a pdf / a mass)** — "with what density did I pick this
  direction?" — is a **scalar**. It is *sampling* information: pdfs, atom
  masses, arclength densities. The whole `measure/` discipline (`Density<M>`,
  `convert`, `ratio`) is about this side.
- **The value (`f`)** — "how much light does this scattering carry?" — is
  **spectral** (`Spectral4`): the BSDF value, a reflectance, a tint. It is the
  integrand's local factor. It is *not* a density and never carries a measure
  brand.

The estimator combines them as `f · cosθ / pdf`. They are different objects, so
they live in different places:

- **`DecomposedMeasure` holds only the scalar structure** — masses, densities,
  arclength densities. It is spectral-blind.
- **The spectral value is the material's**, paired *beside* the measure, not
  stuffed inside it. `Material.sample` asks the measure for `{component, wi,
  pdf}` and attaches `f` (computed from `wo, wi, λ, mode`). `Material.evaluate`
  composes the measure's AC pdf with its own `f(wi)`.

**Why this is right — a density is a scalar.** A pdf is `dP/dμ`: probability per
unit of reference measure, one real number. It has no wavelength — probability
is colorless. So `DecomposedMeasure` holds scalar structure not by an ordering
convention but by *what a density is*. `measure/` (the density algebra) and
`spectral/` (the wavelength/color pipeline) are **independent sibling
foundations**: neither imports the other, because a density is not a color and a
color is not a density. The only natural dependency, if it ever appears, runs
*from* spectral *to* measure (a wavelength pdf branding itself `Density<nm>`),
never the reverse. Baking `Spectral4` into `DecomposedMeasure` would be a
category error — attaching color to a probability — well before it is any lint
concern.

**Why this is also right — and the same fact as hero-wavelength transport.**
Four wavelengths ride one shared path (design/04, §hero-packet): the *sampling
decisions* — which direction, reflect-vs-transmit — are made once,
wavelength-independently, so the **pdf is one scalar shared across all four
lanes**; only the *value* `f = [ρ(λ₀)/π, …, ρ(λ₃)/π]` differs per lane. The
scalar-measure / spectral-value split *is* the hero-wavelength design seen from
the other side: one shared path (scalar sampling) carrying four colors
(spectral values). This holds until wavelengths stop sharing the geometry, and
there are **two distinct future cases, kept separate**:

- A **dispersive surface** (a prism, η(λ) glass) forks the lanes' directions.
  The response is **collapse to the hero** (design/04): drop the companion
  lanes, continue monochromatic. Densities stay **scalar** — you carry one lane
  onward, never four different-geometry ones — so the scalar-measure design is
  untouched. Collapse is per-path and lazy: only paths that actually refract
  through the dispersive object collapse, and only from that vertex on.
- A **chromatic medium** (wavelength-dependent extinction σ(λ)) is the only
  case that genuinely makes densities **per-lane** — free-flight is continuous
  and cannot be collapsed at a single event, so each lane samples its own
  distance with its own pdf. *That* is the carrier migration of doc 02 §3
  (`Density` becomes 4-lane), a bigger and separate seam (design/04 notes it
  "fires before dispersion does").

Both are ledgered, neither is built; every present material is non-dispersive
and shares one geometry across all four lanes.

**The delta-weight asymmetry, and why it is intrinsic.** For a **continuous**
direction the value is `f` (spectral) and the pdf is scalar, *separately*. For
a **delta atom** the two cannot be separated — `f` and `pdf` are both
categorical ("infinite"), and only their **product**, the throughput weight, is
finite. So a sampled atom carries a spectral *weight* (`f·cos` collapsed with
the delta) while a sampled AC point carries `f` + a scalar pdf. This is the
POC's `BsdfSample` union exactly (`delta: {weight}` vs `continuous: {f, pdf}`),
and it is a fact about delta events, not an artifact of the layering. The
`Component` tag tells the estimator which reading it holds.

## 5. The `Material` contract, in the local frame

Materials work **purely in `LocalDir`** — a unit vector with `z` along the
normal — and never see ambient coordinates (doc 02 §1 principle 3; the `Frame`
is the one ambient↔local crossing, doc 02 §5). In the local frame the
arithmetic collapses: `cosθ = w.z`, `reflect(w) = (−w.x, −w.y, w.z)`, the
hemisphere test is `w.z > 0`, and the POC's `orthonormalBasis`/passed-in
`normal` disappear entirely.

```ts
export type TransportMode = 'from-camera' | 'from-light';   // §7 — by subpath origin

export interface BsdfAxes {   // the reserved per-bounce axes, as a value
  readonly lobe: number;      // BsdfLobe — the component selector (§2)
  readonly u: number;         // BsdfU    — within-component
  readonly v: number;         // BsdfV    — within-component
}

export type SpectralSample = readonly [number, number, number, number];
  // the WAVELENGTH_COUNT wavelengths in flight (design/04) — sized by the
  // constant, not welded to 4 (design/04's C-is-a-named-constant amendment);
  // shown as a 4-tuple while C = 4. A named alias now so the dispersion
  // carrier-migration seam (doc 02 §3) has a home; carries only the λ while
  // every material is non-dispersive.

export type BsdfSample =
  | { readonly kind: 'smooth';
      readonly wi: LocalDir;
      readonly f: Spectral4;                    // per-lane BSDF value
      readonly pdf: Density<'solid-angle'>; }
  | { readonly kind: 'atom';
      readonly wi: LocalDir;
      readonly weight: Spectral4;               // f·cos collapsed with the delta (§4)
      readonly lobe: 'mirror' | 'reflect' | 'transmit';  // diagnostic identity (design/07)
      readonly uLobe: number | null;            // the lobe-selection comparands, when a
      readonly fresnelF: number | null; };      // stochastic choice was made (microscope)

export interface Material {
  /** The chart-local scattering measure on outgoing directions at wo, for the
   * wavelengths λ — a DecomposedMeasure<LocalDir,'solid-angle'>. Delta-ness is
   * this measure's `density ≡ null` (§3), not a stored flag. */
  measure(wo: LocalDir, λ: SpectralSample): DecomposedMeasure<LocalDir, 'solid-angle'>;
  /** Draw an outgoing direction and attach its spectral value (§4). Composes
   * measure().sample with the material's own f/weight. */
  sample(wo: LocalDir, λ: SpectralSample, u: BsdfAxes, mode: TransportMode): BsdfSample | null;
  /** f and the AC pdf for a foreign wi (NEE/MIS). Null ⇔ delta — a delta BSDF
   * cannot be evaluated, only sampled, and the type says so (doc 02 §6). The
   * reverse-pdf seam (BDPT) joins this result later, §10. */
  evaluate(wo: LocalDir, wi: LocalDir, λ: SpectralSample, mode: TransportMode):
    { f: Spectral4; pdf: Density<'solid-angle'> } | null;
}
```

`measure()` is exposed as well as `sample()`/`evaluate()` so the **generic
measure referee** (§8) can run against the raw decomposition; `sample`/
`evaluate` are the estimator-facing pair, and they are thin compositions of
`measure()` with the material's spectral value (the one-writer rule, doc 02 §9:
the pdf a material samples with and the pdf it evaluates with come from *one*
place — its `measure()`).

## 6. The three occupants

All three are stated as *which components of the trichotomy they present* (doc
05 §3), and their masses/values follow the §4 split: **`mass` is the branching
probability (measure, scalar); `value` is the spectral attenuation.**

**Diffuse (Lambertian) — AC only.** No atoms, no curves; AC density `pdf =
cosθ/π` (cosine-weighted hemisphere), value `f = ρ/π` per lane (`ρ` the albedo
at the four λ). `density ≡ cosθ/π` is non-null, so it is *not* delta. Sampling:
the polar map `r = √u, φ = 2πv`, `wi = (r cosφ, r sinφ, √(1−u))` — pure local
coordinates.

**Mirror — one atom.** A single atom at `reflect(wo) = (−wo.x, −wo.y, wo.z)`,
`mass = 1` (it is the only lobe — always selected, no branching), value =
`reflectance` per lane (the attenuation lives in the value, §4). `density ≡
null` ⇒ delta, derived.

**Dielectric — two atoms, Fresnel-weighted.** Atoms at `reflect(wo)` and the
refracted `transmit(wo)`, with **masses `F` and `1−F`** (`F` the unpolarized
Fresnel reflectance — a *branching* probability, so it is the measure) and
value `tint` on each (the spectral attenuation, `1` for clear glass). Total mass
`= 1` (lossless), so the selector picks reflect with `selectProb = F`. The
estimator's fold `(mass · value)/selectProb = (F · tint)/F = tint` **derives**
the POC's "the Fresnel factor cancels in each lobe" — the material writes
`mass = F, value = tint` and never writes `1/F`; the cancellation is a
consequence of sampling proportional to mass. **Total internal reflection**
falls out as `F = 1` (both lobes become the reflect atom; the refracted
direction is undefined and never sampled) — no special case. Non-dispersive:
one `η` for all four lanes, so `F` is scalar (shared across lanes) and the
collapse seam never fires. `density ≡ null` ⇒ delta.

## 7. `TransportMode`: the refraction asymmetry, named by origin

**The one physical fact.** Radiance is not conserved across a refractive
interface: crossing into medium `t` from medium `i`, a beam's solid angle is
squeezed by Snell's law and its radiance scales by `(η_t/η_i)²` (the beam is
`n²` brighter inside glass). What is invariant along the ray is `L/n²`.
Consequently **radiance** transport picks up `(η_t/η_i)²` and **importance** —
the sensor-side adjoint quantity, flowing the other way — picks up the
reciprocal `(η_i/η_t)²`. Both transform, oppositely; their product is 1, which
is why a complete camera↔light path carries a factor and its inverse and they
cancel over any closed enter/exit pair.

**The flag is named by subpath origin** (owner-adjudicated 2026-07-21; refines
doc 02 §6, which sketched `'radiance' | 'importance'`):

```ts
export type TransportMode = 'from-camera' | 'from-light';
  // which end a subpath emanates from — a per-subpath fact, not per-path.
```

This is not a proxy for radiance-vs-importance; it is the **definition** of
those two quantities unfolded. Radiance is, by definition, the quantity *sourced
at lights* and flowing toward sensors; importance is the quantity *sourced at
the sensor* and flowing toward lights (Veach's formal adjoint). A subpath is
traced away from its origin carrying the quantity sourced there, so `from-light
⟺ radiance` and `from-camera ⟺ importance` are identities, not correlations —
they cannot drift apart. Naming the **origin** names the *cause*; radiance and
importance are the *effect*, whose two circulating descriptions are themselves
opposite (the note closing this section), while the origin is the one fact
everyone agrees on.

Every consumer of the flag asks exactly this "which quantity am I transporting"
question — which *is* "where did this subpath start": refraction's η² (now), the
shading-normal asymmetry (meshes, doc 02 §15 — its second customer), and
fluorescence's transposed re-emission (later).

**The asserted formulas** (both written down — neither origin is "bare"). At a
transmission crossing from the incident-side index `η_i` to the transmitted-side
index `η_t` (the material reads entering/exiting from `sign(wo.z)` and forms
`ηrel = η_t/η_i`):

- **`from-light`** (carrying radiance): transmit `weight = tint · ηrel²`
- **`from-camera`** (carrying importance): transmit `weight = tint / ηrel²`

For a camera ray entering glass (`η_i = 1`, `η_t = 1.5`, `ηrel = 1.5`),
`from-camera` gives `tint / 1.5² = tint / 2.25` — matching the POC's verified
camera-path number exactly (`1/(etaRel²)`, `etaRel = 1.5`). `from-light` gives
`tint · 2.25` — radiance brighter inside glass, as physics requires. Reflection,
diffuse, and mirror are origin-independent (symmetric); future phase functions
are symmetric and ignore the parameter.

**Two disciplines keep the name honest.** (1) The flag is **per-subpath**: a
bidirectional path has a `from-camera` stretch and a `from-light` stretch, so
`from-camera` means "*this subpath* emanates from the camera side," never "the
whole path started at the camera." (2) The flag governs the transported-quantity
**value factor only** — it is *not* passed into the reverse-density computation
(the BDPT MIS question "what pdf would the *other* subpath have used?"), which is
a density, not a transported quantity, and is its own seam (doc 02 §6, §10).
Keeping the two apart is what stops origin-naming from ever getting muddy.

**The witness runs on an atypical path.** The η² factors telescope to 1 over
any closed enter/exit pair, so a typical scene (a glass ball in air) cannot see
whether the factor is present or absent — the POC's light tracer got the factor
wrong and looked correct for exactly this reason (doc 02 §6, "correct only by a
scene accident"). The test therefore uses an **emitter-in-glass (or
camera-in-glass)** configuration — a single, uncancelled crossing — and asserts
each origin's transmit weight equals its formula above (the F-ETA witness model,
design/08 lineage). It asserts a formula, never a sign guess.

**Reduced radiance is deferred to media.** Transporting the invariant `L/n²`
would make the interface a non-event and dissolve the asymmetry entirely — the
deepest-math option — but it makes the carried quantity non-physical (the
microscope would show `L/n²`, not `L`), which fights Ariadne's "the renderer
explains itself" commitment; and with surfaces-only, single-IOR,
non-dispersive glass it relocates the *same two multiplications* onto the
carried quantity while buying no simplification. It earns its keep only when
nested/participating media make tracking physical radiance across many
interfaces heavy — the `media/` era, already ledgered (doc 02 §15). We carry
physical quantities now and name the asymmetry at the event; reduced radiance is
recorded here as the media-era alternative, not built. The `etaScale`
roulette-variance accumulator stays deferred (design/05): it is variance, not
correctness, since the factors cancel over closed pairs.

> **Why not `'radiance' | 'importance'`?** Both names in circulation are
> opposite, and both name a *contested* quantity. pbrt calls the camera path
> `Radiance` — by the *goal* of the computation (the camera estimates radiance).
> Veach calls it importance — by the *cargo* (the camera ray physically carries
> the adjoint, importance). They must disagree, because for a camera ray goal
> and cargo are adjoint: the pixel is `⟨W, L⟩`, so you *compute* radiance by
> *carrying* importance. `from-camera`/`from-light` names the one fact both
> agree on — where the subpath started — so it cannot be a misnomer, and it
> reads plainly in the estimator (`pt` traces `from-camera`, `lt` traces
> `from-light`). Our own `references/light-transport.md`/`materials.md` still
> speak pbrt's words; read them with this in mind — this doc's convention is the
> authority.

## 8. The referee and witness battery

The standing obligation (doc 04 §7): **no sampler or density lands without its
referee beside it.** The §4 split produces two referee flavors, both named in
the reviewed docs:

**The generic measure referee** (`measure/`'s, doc 02 §3 — "one generic referee
harness over any instance"). Value-blind, so it runs against *any*
`DecomposedMeasure`:

- **χ² of the sampler against its declared density** — bin `sample()`'s smooth
  draws, compare to `density(·)`; the atom/curve masses against their selection
  frequencies.
- **normalization** — the total measure integrates to `Σ masses + ∫ densities`
  = its stated total (1 for a lossless scatter); the AC density integrates to
  its declared AC mass over `X`.

**The material referee** (needs the spectral `f`, `npm run verify`):

- **white-furnace / energy conservation** — the directional-hemispherical
  reflectance `∫ f·cosθ dω + Σ atom weights ≤ 1` per lane, **atoms and AC
  together** (a diffuse albedo ≤ 1; a dielectric's F + (1−F) energy split = 1;
  a mirror's reflectance ≤ 1).
- **reciprocity** — `f(wo→wi) = f(wi→wo)` for the symmetric BSDFs (diffuse);
  the dielectric's *deliberate* non-reciprocity is the `TransportMode` factor of
  §7, checked by that witness rather than asserted symmetric.

**Hand-witnesses** (fast suite, first-principles, independent of the POC — doc
04 §7's third net):

- diffuse `f = ρ/π`, `pdf = cosθ/π`, and cosine-weighted samples respect the
  hemisphere;
- Fresnel values at known angles (normal incidence `F₀ = ((η−1)/(η+1))²`;
  Brewster; the TIR threshold `F = 1`);
- the reflection law `reflect(wo) = (−wo.x, −wo.y, wo.z)` in the local frame;
- Snell's law for the refracted direction;
- the §7 `TransportMode` formulas on the atypical path.

## 9. The GPU twin's status

`DecomposedMeasure`, with its runtime arrays of atoms and curves, is a
**definition-side (f64 reference) value**. The engine twin never sees an
enumerable interface — doc 02 §6 and the bounded-state rule (doc 02 §1
principle 9): the WGSL compiles the *same mathematics* as hand-unrolled
per-material branches, checked against the reference per-decision by the
microscope (stage 5+). This is anticipated by the two-execution architecture,
not a compromise of the general object: the general object is how the
*definition* stays legible and uniform; the branch is its measured twin.

## 10. What is not built (named seams, deferred with triggers)

- **Curves are present but empty.** Every present occupant has `curves: []`. The
  `Curve` internals — arclength membership by deterministic re-solve, the
  curve-connection technique species, the arclength measure union member — are
  pinned to the **first curve-supported occupant** (an ideal-fibre material or
  an idealized line light), doc 02 §15. Declared in the type, not implemented.
- **Reverse densities** join `evaluate`'s result at **BDPT** (doc 02 §6 seam);
  recoverability holds the invariant until then. Not built.
- **Per-lane (Spectral4-valued) masses/densities** arrive with the **first
  chromatic medium / dispersion**, together with the collapse-to-hero
  (design/04) — the carrier migration of doc 02 §3. Masses/densities are scalar
  until then.
- **`'length'` (arclength) and other measure-union members** join with their
  occupants (curves, media) — a free union extension (doc 02 §3).
- **Reduced-radiance transport** (§7) is the media-era alternative to the
  explicit η² factor; recorded, not built.
- **Absorption/termination as an explicit selector outcome** (total mass `< 1`)
  is supported by the §2 mechanism but exercised only when a lossy split
  material exists; the present mirror/diffuse put attenuation in the *value*,
  and the dielectric is lossless.

## Boundaries

This document does not: build the emitter/sensor instances of
`DecomposedMeasure` (that is `endpoints/`, the next Stage-2 thread, doc 02 §7);
finalize the estimator's throughput fold or the MIS treatment of the stratum
letters (that is `estimator/`, stage 3, doc 02 §9); settle the scene's binding
of materials to carriers (doc 03); specify WGSL layouts (stage 5, carrying the
measured decisions); or reopen doc 02 §3/§6's interface layer — it fills their
named seams, with the single flagged refinement of the `TransportMode` naming
(§7), taken with the owner's approval and leaving the interface unchanged.
