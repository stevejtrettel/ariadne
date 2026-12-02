# 13 — Measurement: the questions, their footprints, and the ledger's border

**Status:** Proposed (2026-07-22, written at the owner's direction after the
measurement walkthrough; awaiting the owner's read; the code follows on
approval, per doc 04 §7). This document settles the Stage-3 **measurement**
thread: the abstractions between the light field and the stored image, each
with one home and one responsibility. It builds on doc 03 §1 (the measurement
is the scene's sibling), doc 02 §10 (film and accumulation live in the
executions; "the pixel grid is an index, not the noun"), design/09 (the
film-average convention and the derived pinhole importance), and the built
sensor (`endpoints/sensors/`); it does not reopen them. Owner-set frame
(2026-07-22): design the seams for general pixel filters **now**, with a
second filter occupant landing beside box to prove them.

---

## 0. The border principle: four jobs, one home each

The chain from light field to image has four jobs, and every abstraction in
this document belongs to exactly one:

> **the measurement asks · the estimator answers · the film remembers · the
> development displays**

| # | Piece | Job | Lives in | Never does |
|---|---|---|---|---|
| 1 | Sensor | continuous physics: rays ↔ film points, response W | `endpoints/sensors/` (built) | know a pixel exists |
| 2 | Filter | the footprint and weighting of one pixel's question | `measurement/` | store; know scene physics |
| 3 | Grid | index ↔ coordinate; ALL film discreteness | `measurement/` | store; weight; sample paths |
| 4 | Measurement | the value {sensor, grid, filter} = the family W_j | `measurement/` | store anything; hold randomness |
| 5 | Contribution | the quantum of answer: one weighted sample record | `measurement/` (the type) | know how it was produced or stored |
| 6 | Pixel cell | fold contributions at one location; report a value | `executions/definition/` (film) | know W_j, filters, sensors |
| 7 | Film | all cells under the grid's indexing + count discipline | `executions/definition/` now; engine film measured (P7) | define questions |
| 8 | Development | cell values → displayable image | `io/`/`instruments/` consumers | accumulate; renormalize physics |

Sampling appears in **none** of them — randomness stays in the estimator
(consuming `sampling/` axes). Storage appears only in 6–7. Physics only
in 1. Discreteness only in 3 and 6–7. The measurement and the film meet
*only* through the grid's pixel index; a measurement edit invalidates exactly
its own film (doc 03 §1's reset discipline, held as a border fact).

## 1. The mathematics: the family W_j, factored

The pairing I_j = ⟨W_j, L⟩ (doc 03 §1) makes the image a finite family of
questions asked of one light field. The family factors:

- **one sensor** (continuous, resolution-free — the built pinhole speaks only
  film coordinates (u,v) ∈ [0,1]²);
- **one grid** (W×H — the only place a pixel count exists);
- **one filter** f (the per-pixel weighting): pixel j's question is
  I_j = ∫ f_j(u) S(u) du / ∫ f_j(u) du, with S the sensor's view of the
  field and f_j the filter centered on pixel j, clipped to the film.

The box filter (constant f over the cell) makes this exactly design/09's
film-average convention — the census behavior, and the configuration the
Stage-3 transcript cross-check compares. The generalization changes the
*question*, never the machinery of answering, because of §2.

## 2. Sample where the weight is (filter importance sampling)

Draw the film point with probability proportional to f_j; then the weight
cancels and **every sample counts 1**, identically to box. Consequences:

- the path tracer's shape is filter-invariant: "pixel + the two film axes →
  film point; average what returns." Box's warp is uniform-in-cell — **bit-
  compatible with the first attempt's jitter**, so seed/transcript parity
  survives untouched;
- the **owned-pixel invariant survives** general filters (doc 02 §10): each
  pixel samples its *own* footprint even where footprints overlap. Overlap
  appears only on the splat side (§5's `cover`), which was already the light
  tracer's path;
- filters with **negative lobes** (Mitchell) cannot be sampled proportionally
  — they need signed weights, a different estimator form. **Refused with a
  trigger** (ringing-quality work, far side of Stage 7); recorded here so the
  restriction is a statement, not an accident.

Prior art, interrogated: pbrt-v4's `FilterSampler` does exactly this —
filters provide importance sampling, and one that samples its own
distribution exactly returns weight 1
([pbr-book.org/4ed, Image Reconstruction](https://www.pbr-book.org/4ed/Sampling_and_Reconstruction/Image_Reconstruction)) —
adopted *because it preserves our own invariants* (fixed axis budget,
owned-pixel writes), not because pbrt does it. Mitsuba 3 ships the same
filter family as plugins (box "about the worst possible reconstruction
filter," kept for completeness; gaussian its default)
([mitsuba rfilters](https://mitsuba.readthedocs.io/en/stable/src/generated/plugins_rfilters.html))
— corroborating box-as-baseline-plus-good-filter as the standard census.

## 3. The Sensor contract grows a sample record (one-time, additions-only)

The thin lens — the sensor's named second occupant — needs an aperture
sample; a shutter later needs a time. The axes are already reserved
(`LensU/V`, `Time`, design/01). So the sensor's input becomes a record now,
while the change is free:

```ts
export interface SensorSample {
  readonly film: FilmPoint;   // consumed by every sensor
  readonly lens: { readonly u: number; readonly v: number }; // pinhole ignores
  readonly time: number;                                     // reserved
}
sampleRay(s: SensorSample): Tangent;
```

`connect` is unchanged. The pinhole reads only `.film`; the contract never
changes signature again. (Owner-adjudicated this session: rename
`SampleKey.pixelX/Y → slotX/slotY` in the same stroke — design/09 already
made "slot" the accurate reading, the hash consumes values not names, and
"pixel" then enters the vocabulary exactly once, meaning the film cell.)

## 4. The Filter: a 1-D profile, as a measure

Every census filter (box, tent, gaussian, Blackman–Harris) is **separable**:
a product of two copies of a 1-D profile. The contract is therefore 1-D, and
it is our measure vocabulary again — a declared density with its sampler,
the thing the generic χ² referee already checks:

```ts
export interface FilterProfile {
  readonly radius: number;               // support, in pixel units
  density(t: number): number;            // ∝ the filter weight, t ∈ [−r, r]
  /** Inverse-CDF draw from density restricted to [lo, hi] ⊆ [−r, r] — the
   * clip is how edge pixels stay exact (§5). One uniform in, one offset out:
   * the axis budget is fixed, replay-stable, no rejection. */
  sample(lo: number, hi: number, u: number): number;
}
```

**Occupants now: box and tent.** Box: r = ½, constant density — the parity
configuration. Tent: r = 1, density falling linearly to zero — its footprint
genuinely overlaps neighbors, which is exactly why it is the seam-proving
second occupant; its clipped inverse CDF is closed-form (piecewise), so every
witness is hand-derivable. Gaussian/Blackman–Harris join later as more
occupants (tabulated inverse CDF — machinery deferred to its trigger).
Interior tents form a partition of unity (weights across pixels sum to 1) —
a witness, not a hope.

## 5. The Grid: one writer of film discreteness

Two maps, both filter-aware, and nothing else in the system converts between
pixel indices and film coordinates:

- **`filmPoint(pixel, u2) → FilmPoint`** — the asking direction (PT): sample
  the filter's clipped footprint around pixel j's center with the two film
  axes. Box reproduces first-attempt jitter exactly.
- **`cover(filmPoint) → readonly {pixel, weight}[]`** — the answering-
  backwards direction (LT splats): the pixels whose footprints cover a film
  point, each with its normalized filter weight (weight 1, one entry, for
  box). The radius bounds the search; the clipped per-pixel mass normalizes
  the weight.

Edge pixels clip and renormalize (the profile's `[lo, hi]`): the question at
the border is stated exactly rather than biased by clamping or discarded by
rejection — fixed axis consumption, deterministic replay.

## 6. The Measurement value and the Contribution record

```ts
/** The questions: plain description, owns nothing that accumulates. */
export interface Measurement {
  readonly sensor: Sensor;
  readonly width: number;   // the grid — the only pixel counts in the system
  readonly height: number;
  readonly filter: FilterProfile;
}

/** One quantum of answer, from any estimator to any film. */
export interface Contribution {
  readonly pixel: number;              // row-major j — the grid's index
  readonly value: Spectral4;           // the sample's spectral answer
  readonly λ: SpectralSample;          // its wavelengths…
  readonly wavelengthPdf: number;      // …and their draw density (design/04)
}
```

The `Contribution` is the **entire** interface between answering and
remembering — PT emits one per path, LT several per connection (via
`cover`), and the film consumes them without knowing which tracer exists.
The spectral→color conversion seam (design/04) rides on this record. The
measurement carries its own id space (doc 03 §3) trivially while there is
one sensor; a non-grid measurement (a single-functional light meter) is the
named future occupant that keeps sensor and grid separate pieces.

## 7. The Film: cells under the grid's indexing (executions' side)

The reference film (`executions/definition/`): `Film<Cell>` — a W×H array of
cells plus the count discipline. A **cell** folds contributions and reports
a value; *what it stores is a representation choice*, the owner's "pixels
could store a spectrum, RGB, or more":

- **first occupant:** the XYZ cell — CIE-convert each spectral contribution
  as it lands (the census behavior; design/09's splat-side conversion);
- **named future occupants that pin the contract:** a spectral-histogram
  cell, a variance-tracking cell, AOV cells.

Counting carries design/09 decision 3 unchanged (owned adds count per
sample; splats deposit uncounted + per-wave increment). The engine film
remains the measured P7 fixed-point idiom (stage 6) — cells are a
definition-runtime freedom, not a GPU promise. Development (XYZ → sRGB,
exposure) consumes the film downstream in `io/`/`instruments/`; the
conversion functions already live in `spectral/`.

## 8. Verification (with the code, doc 04 §7)

- **Filter referees (generic χ², per profile):** sampler vs declared density
  on full and clipped supports; normalization of clipped masses.
- **Filter witnesses (hand-derived):** box ≡ uniform-in-cell (the parity
  pin); tent's closed-form inverse CDF at chosen u; interior partition of
  unity (`cover` weights sum to 1); edge-pixel clipped masses.
- **Grid witnesses:** `filmPoint`/`cover` are mutually consistent (a sampled
  film point's cover includes its pixel with the right weight); index maps
  round-trip.
- **The sensor referee lands (deferred from endpoints):** a constant field
  through measurement + film yields the constant — every pixel, both
  filters; the FIS weight-1 property makes it exact per sample.
- **The end-to-end seam proof is Stage 4's:** the PT/LT equality gate run
  *under the tent filter* — the two tracers approach one filter from
  opposite directions and must converge to the same image. The LT splat
  formula gains its filter-weight factor there, as an extension of
  design/09's derivation on the page — an owed derivation, named now.

## Boundaries

This document does not: build any estimator, driver, or walk (Stage 3's
remaining threads); re-derive the LT splat constant under filters (Stage 4,
extending design/09); build thin-lens or time sampling (the `SensorSample`
fields are reserved, their axes already budgeted); build negative-lobe
filters (refused with trigger, §2); design GPU film layouts (P7 measured,
stage 6); or design the development/tonemapping pipeline (a film consumer,
its own conversation when images exist).
