# Ariadne — Decision Space

## Purpose, and how to read this against the rest of the set

This is the deliberation material — the map of decisions that the planning conversation will actually work through. It is deliberately a _space_, not a specification: its open questions are content, not gaps to be apologized for, because the reasoning around a decision teaches more than a premature resolution would.

Read it having read the first three documents, because it sits _below_ them. The durable commitments in the identity document — propagation separated from scattering, spectral-and-geometry-general transport, replayable sampling, explicit densities and measures, wavefront-native execution, self-observability — are not relitigated here. They are the settled ground; this document explores the choices that remain _once those are assumed_. When a decision below seems to touch a commitment, the commitment wins, and only the implementation of it is open.

The invariants-versus-representations lens is the tool for reading every entry. A decision that determines _what mathematical information is preserved_ (which densities, which measures, which transport components, whether reverse construction is recoverable) is invariant-bearing: expensive to get wrong, hard to reverse, and worth resolving early and carefully. A decision that only determines _how information is laid out or scheduled_ (BVH format, sort implementation, exact packing, queue-growth policy) is representational: safely provisional, resolvable by a focused prototype, and cheap to change later. The two closing sections make this split explicit; the vocabulary throughout — record, profile, propagator, transport value, density, measure — is the vocabulary fixed in the transport-model document.

One matter of emphasis, since it governs where deliberation should start. Most of these decisions should first be resolved _for the core vertical slice_ — spectral unidirectional path tracing on the wavefront architecture — and only revisited for the wider envelope (bidirectional methods, media, guiding, differentiable transport, exotic propagators) when those are actually reached. The envelope decisions appear here so the core choices do not accidentally foreclose them, not because they are near-term.

At this stage, the goal is not to freeze the architecture. The goal is to identify the major design decisions, understand their consequences and dependencies, and design focused prototypes that can resolve uncertainty.

Each major decision should eventually receive an Architecture Decision Record containing:

```text
Title
Status
Context
Problem
Candidate approaches
Advantages
Disadvantages
Capabilities affected
Dependencies
Prototype or benchmark
Decision
Reasons
Conditions for revisiting
```

Suggested statuses are `Unexplored`, `Under discussion`, `Prototyping`, `Provisional`, `Accepted`, and `Superseded`.

## 1. Transport representation

### Central question

What physical or mathematical quantity does Ariadne transport?

### Candidate scope

- RGB preview transport;
- hero-wavelength spectral transport;
- wavelength packets;
- dense spectral distributions;
- polarized transport;
- transient transport;
- differentiable transport values;
- wavelength-changing events.

### Architectural alternatives

- one universal transport structure;
- compile-time transport profiles;
- optional state extensions;
- generated composite transport types.

### Questions

- Is wavelength fixed along a path?
- Can events change wavelength?
- Is optical length always carried?
- How should polarization frames be represented?
- Can transient, polarized, and differentiable profiles compose?

### Prototype

Implement the same small scene with RGB, hero-wavelength, and short wavelength-packet variants. Compare state size, shader complexity, convergence, and material API friction.

## 2. Path representation

### Alternatives

- minimal streaming state;
- explicit path-vertex arrays;
- replay-only reconstruction;
- hybrid profiles selected by the integrator.

### Questions

- Which vertex fields are universally required?
- Are paths stored contiguously?
- How are variable lengths represented?
- Which algorithms require persistent paths?
- Which state can be reconstructed from replay?
- How are delta and null events encoded?

### Prototype

Build a diagnostic camera/light subpath recorder before full BDPT and measure several AOS/SOA layouts.

## 3. Sampling and probability

### Sampler alternatives

- stateful PRNG;
- counter-based random access;
- scrambled Sobol;
- blue-noise sequences;
- recorded primary-sample vectors;
- MLT-specific mutation storage.

### Density alternatives

- store only PDF-divided throughput;
- local forward PDFs;
- forward and reverse PDFs;
- complete strategy densities;
- ratios sufficient for MIS reconstruction.

### Questions

- What are the canonical surface and volume measures?
- How are discrete and singular samples represented?
- How are propagation Jacobians incorporated?
- Are dimensions semantic or sequential?
- How are variable-length paths assigned dimensions?

### Prototype

Implement keyed counter sampling, scripted debugging samples, exact replay, and a scrambled Sobol backend under one interface.

## 4. GPU execution architecture

### Alternatives

- megakernel;
- fully decomposed wavefront;
- hybrid wavefront with compiler-selected fusion.

### Questions

- What are the initial queues?
- Which queue primitives are generic?
- What stages should be fused?
- How expensive are WebGPU dispatch and memory boundaries?
- Can the GPU control queue-dependent indirect dispatch?
- How are queue overflow and growth handled?

### Prototype

Implement equivalent minimal megakernel, decomposed wavefront, and hybrid tracers and benchmark scenes with different divergence patterns.

## 5. Propagation and traversal

### Propagation models

- Euclidean rays;
- homogeneous and graded-index optics;
- SDF or implicit propagation;
- constant-curvature geodesics;
- general Riemannian or relativistic trajectories;
- Hamiltonian flows;
- quotient-space reductions.

### Central structural question

Should propagation and geometry traversal be one backend or separate cooperating systems?

### Connection questions

- Can two endpoints have zero, one, or many connecting trajectories?
- Who solves a connection boundary-value problem?
- Who reports its Jacobian and density?
- How are numerical failures represented?

### Prototype

Place Euclidean rays, SDF tracing, and a simple graded-index numerical propagator behind one experimental contract.

## 6. Geometry and acceleration

### Geometry classes

Triangles, curves, analytic primitives, implicit surfaces, SDFs, instances, animated meshes, procedural intersections, volume boundaries, and mathematical quotient domains.

### Decisions

- binary versus wide BVHs;
- AABB precision and quantization;
- TLAS/BLAS logical hierarchy;
- CPU versus GPU construction;
- stack, short stack, or stackless traversal;
- motion bounds;
- stable primitive identity;
- future ray-query integration.

### Prototype

Begin with a clear CPU-built BVH and compact WGSL traversal hit records. Do not prematurely optimize construction.

## 7. Material representation

### Alternatives

- fully specialized shader generation;
- runtime material interpreter;
- closure-based hybrid;
- limited material families with generated dispatch.

### Questions

- What is the smallest useful closure vocabulary?
- How are layered and measured materials represented?
- Can user WGSL modules be imported safely?
- How are lobe sampling, reverse PDFs, and event classifications exposed?
- How do logical textures map to constrained physical bindings?

### Prototype

Implement a small material set using specialized and closure-based approaches and compare code size, dispatch coherence, and extensibility.

## 8. Participating media

### Capabilities

Homogeneous and heterogeneous media, nested boundaries, null collisions, majorants, spectral extinction, anisotropic phase functions, fluorescence, and stochastic transmittance estimators.

### Questions

- Is medium state one ID or a stack?
- Are null events explicit path vertices?
- How are reverse volume densities defined?
- Can transmittance itself be estimator-valued?
- How do wavelength-changing media interact with replay?

### Prototype

Implement homogeneous free flight, delta tracking, and ratio tracking to discover the appropriate medium-result contract.

## 9. Sensors, emitters, and film

### Endpoint questions

- Should sensors and emitters have symmetric position/direction operations?
- How are delta-position and delta-direction endpoints represented?
- Where do time and wavelength sampling occur?
- How are compound lenses and environment maps expressed?

### Measurement questions

- Is the film pixel based or contribution-record based?
- Can one path produce several measurements?
- How are arbitrary splats reduced?
- How are spectra, transient bins, gradients, and diagnostics accumulated?

### Prototype

Exercise a shared endpoint interface with pinhole, thin lens, area, and environment endpoints; accumulate both an RGB image and a small transient histogram.

## 10. Scene compilation and identity

### Questions

- Which logical IDs survive resource packing?
- What dependency graph maps parameter edits to derived resources?
- How are transform, material, mesh, and propagator edits invalidated differently?
- What makes cached guiding or temporal data valid?
- Can an experiment reproduce an exact compiled scene?

### Prototype

Build a minimal scene compiler with stable IDs, packed GPU indices, version counters, and explicit rebuild reports.

## 11. Differential and differentiable rendering

### Distinct derivative systems

- geometric propagation differentials;
- ray and texture footprints;
- derivatives with respect to scene parameters;
- path-replay derivatives;
- visibility-discontinuity estimators.

### Questions

- Is there a central parameter registry?
- Which operations expose analytic derivatives?
- Can numerical propagators integrate variational equations?
- Should derivative transport be a compiled profile?
- What future need would justify an AD-capable intermediate representation?

### Prototype

Start with stable parameter IDs and correlated finite differences. Separately prototype endpoint derivatives for one numerical propagator.

## 12. Precision and numerical robustness

### Candidate tools

Local frames, origin rebasing, scene normalization, logarithmic densities, compensated accumulation, adaptive integration, scaled throughput, double-single arithmetic, and high-precision CPU references.

### Questions

- Should long products be stored logarithmically?
- What errors are acceptable in MIS weights?
- How are trajectory tolerances specified?
- How are failed or ambiguous connections represented?
- Which operations require certified or bounded error?

### Prototype

Create stress scenes for large scale ratios, grazing hits, long integrations, high depth, and nearly singular connections.

## 13. Shader composition

### Alternatives

- WGSL string/module composition;
- declarative schema generation;
- TypeScript expression DSL;
- custom typed intermediate representation;
- runtime tagged dispatch.

### Questions

- What are the minimum interface and type checks needed?
- How are bindings assigned and variants cached?
- How are source locations and errors preserved?
- What concrete limitations would justify a custom IR?

### Prototype

Begin with a transparent WGSL module graph and generated schemas. Record pain points before considering a compiler IR.

## 14. WebGPU resource strategy

### Questions

- What belongs in global, scene, integrator, and pass bind groups?
- How are many textures represented without portable bindless access?
- Are queue buffers persistent or transient?
- How do capacities grow?
- How are optional subgroups and `f16` exploited without becoming requirements?

### Device profiles

- portable;
- enhanced;
- experimental.

## 15. Research observability

The renderer should eventually expose:

- single-path replay and inspection;
- all random samples used by a path;
- throughput, density, and MIS histories;
- queue sizes and amplification;
- per-stage timings and byte estimates;
- failure and termination classifications;
- estimator and strategy attribution;
- CPU/GPU differential comparisons.

### Prototype

Build the path inspector before implementing the first complex integrator.

## 16. Validation

### Test layers

- deterministic unit tests;
- PDF normalization and chi-square tests;
- physical energy and reciprocity tests;
- correlated CPU/GPU comparisons;
- statistical image tests;
- reference scenes for diffuse, glass, caustic, volume, spectral, curved-space, and manifold cases.

## 17. Algorithmic experiments

Use major algorithms to test architectural hypotheses:

- spectral path tracing: transport and replay;
- BDPT: explicit path measures and endpoint symmetry;
- media: generalized stochastic events;
- VCM: spatial indexing and reduction;
- PSSMLT: mutable primary samples;
- manifold methods: differential propagation and solvers;
- guiding: persistent online distributions;
- ReSTIR: stable identity and path mappings;
- differentiable rendering: parameter and replay semantics.

## 18. Expensive decisions to investigate early

- transport-value representation;
- path and vertex semantics;
- density measures and reverse PDFs;
- replayable sampling conventions;
- propagation/scattering separation;
- endpoint and measurement semantics;
- scene and parameter identity;
- wavefront queue architecture;
- shader composition model;
- medium estimator contract.

Investigation does not imply immediate commitment.

## 19. Safely provisional decisions

- exact BVH layout;
- exact sort implementation;
- particular hash function;
- exact spectrum reconstruction;
- queue growth policy;
- final closure vocabulary;
- guiding representation;
- neural architecture;
- UI and file formats.

## Guiding principle

The two sections above are the invariants-versus-representations lens applied to this whole map. Section 18 collects the invariant-bearing decisions — the ones that determine what mathematical information the renderer preserves, which are expensive to reverse and worth resolving deliberately and early. Section 19 collects the representational decisions — layouts, implementations, and policies that a prototype can settle and that cost little to change later. Sorting any new decision into one of these two piles is the first move when it arises.

> Preserve the mathematical information required by advanced estimators, but postpone implementation choices that focused prototypes can resolve. Invariants are guarded; representations stay lazy.
