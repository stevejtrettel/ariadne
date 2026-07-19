# Estimator theory — techniques, MIS, and correctness certificates

Sources consulted for the architecture vocabulary
(docs/architecture/00 and 01; later the architecture document itself).
Convention as everywhere in references/: a source earns its line by
being used, and the use site cites back here. Veach's thesis and the
pbrt measurement-equation material are already annotated in
`light-transport.md` (chapter 4 / §16.1); the entries here are the
estimator-theory chapters and the papers behind the amendments.

- **Veach 1997, chapters 8–10** (MIS; the path-integral formulation;
  bidirectional estimators) — the frame the whole vocabulary
  instantiates: the measurement as an integral over stratified path
  space, techniques as sampling strategies with densities in a common
  measure, MIS weights as a partition of unity, delta components handled
  categorically with zero-weight care for unsampleable strategies (the
  origin of architecture/01's "stratum matching is a lemma").
  https://graphics.stanford.edu/papers/veach_thesis/

- **Miller, Georgiev, Jarosz 2019, "A null-scattering path integral
  formulation of light transport"** (SIGGRAPH) — null collisions as
  genuine path vertices, restoring evaluable f and honest densities in
  participating media, where classical delta/ratio tracking collapses
  f/p into a single tracked ratio (exactly the shortcut Ariadne's
  invariants forbid). Used with a caveat the paper's framing invites but
  does not stress: the extended space is majorant-dependent, so it is a
  family of exact reformulations, not a canonical domain
  (architecture/01, Round 1 finding 1).

- **Georgiev, Křivánek, Davidovič, Slusallek 2012, "Light transport
  simulation with vertex connection and merging"** (SIGGRAPH Asia; with
  Hachisuka et al.'s concurrent "unified path sampling") — photon
  merging reinterpreted as a sampling technique so one MIS spans
  connections and merges. Cited twice over: as the classical
  "reinterpretation" coping strategy for multi-sample techniques, and as
  the standing exemplar that composing certified components requires a
  new proof (architecture/01, Round 1 finding 4).
  https://iliyan.com/publications/VertexMerging

- **Zeltner, Georgiev, Jakob 2020, "Specular manifold sampling for
  rendering high-frequency caustics and glints"** (SIGGRAPH) — a
  technique whose density (the Newton basin's probability) is not
  evaluable, only unbiasedly estimable via Bernoulli-trial reciprocal
  estimation. The exemplar of the "estimated-intensity outer edge" that
  the deterministic-connect contract deliberately stays out of
  (architecture/00 §7).
  https://rgl.epfl.ch/publications/Zeltner2020Specular

- **Bitterli et al. 2020 (ReSTIR) and Lin et al. 2022 (GRIS,
  "Generalized resampled importance sampling: foundations of
  ReSTIR")** — resampling with unbiased contribution weights
  (E[W] = 1/pdf): the deployed proof that state-of-the-art already does
  its Radon–Nikodym bookkeeping in expectation when densities are
  unevaluable; shift-map Jacobians as pushforward derivatives. The
  storage-duality aspect is annotated in `path-data.md`; here the use is
  the certificate species "resampled" in the estimator taxonomy.
  https://benedikt-bitterli.me/restir/

- **Tierney 1998, "A note on Metropolis–Hastings kernels for general
  state spaces"** (Annals of Applied Probability 8(1)) — the acceptance
  ratio defined as the Radon–Nikodym derivative of the reversed pair
  measure against the forward one. The general-state-space form that
  path-space MLT over mixed continuous/discrete proposals actually
  needs, and the one leg of the "everything is an RN derivative" slogan
  that survived scrutiny intact (architecture/01, Round 1 finding 3).

- **Kondapaneni, Vévoda, Grittmann, Skřivan, Slusallek, Křivánek 2019,
  "Optimal multiple importance sampling"** (SIGGRAPH) — provably optimal
  MIS weights sum to one but can be _negative_: the partition of unity
  is the unbiasedness certificate, nonnegativity is not, and weights are
  policy rather than derivatives (architecture/01, Round 1 finding 3).

- **Grittmann, Georgiev, Slusallek, Křivánek 2019, "Variance-aware
  multiple importance sampling"** (SIGGRAPH Asia) — the balance
  heuristic's near-optimality fails under correlated sample families
  (BDPT's (s,t) fan being the canonical case). The evidence that
  Campbell-style intensity MIS keeps unbiasedness but arrives stripped
  of variance guarantees — the caveat stated in architecture/00 §1's
  limits (architecture/01, Round 1 finding 2).

- **West, Georgiev, Gruson, Hachisuka 2020, "Continuous multiple
  importance sampling"** (SIGGRAPH) — MIS over uncountable technique
  families (the partition of unity becomes an integral). Named as the
  known extension past the finite-family estimator definition; not
  designed for now.

- **Wilkie, Nawaz, Droske, Weidlich, Hanika 2014, "Hero wavelength
  spectral sampling"** (EGSR) — wavelength as a sampled coordinate with
  MIS across the rotated packet: the classical per-case handling of one
  correlated-family instance, absorbed by treating λ as part of the
  domain (pbrt-v4 implements this; design/04 owns Ariadne's spectral
  choices).

- **Kelemen, Szirmay-Kalos, Antal, Csonka 2002, "A simple and robust
  mutation strategy for the Metropolis light transport algorithm"**
  (Eurographics) — primary-sample-space MLT: run the chain on the
  sampler's input cube so the entire technique layer is reused
  unchanged. The published confirmation that Ariadne's replay invariant
  plus the OverlayProvider seam _is_ the PSSMLT interface
  (design/01's anticipation, restated in the architecture vocabulary as
  "Metropolis works in the domain of Φ").
