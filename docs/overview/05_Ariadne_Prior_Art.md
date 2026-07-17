# Ariadne — Prior Art

## Purpose, and why this comes last

This document compares several influential modern research and reference rendering systems, focusing on architectural lessons relevant to Ariadne rather than attempting a feature-by-feature ranking.

It is reference material, not a decision surface. It comes last in the set on purpose: it is most useful _after_ the reader holds Ariadne's own model, so that these systems are read through Ariadne's commitments rather than absorbed as defaults. That ordering matters because every system here was built for a friendlier or different machine — native APIs, hardware ray queries, richer atomics, broad pointer-like resource models, mature JIT — and most of them assume Euclidean straight-line segments at a deep level even where their material and integrator layers are modular. Read naively, their abstractions import assumptions the platform document already ruled out and the transport model deliberately rejects. Read through the lens, they are a rich source of patterns worth borrowing _selectively_.

The test to apply to every borrowed idea is the one this document itself lands on at the end: does the design still make sense when a segment is a numerically integrated trajectory with several possible endpoint connections, on a machine with no recursion, no float atomics, and no portable ray-query API? Where the answer is yes, borrow freely. Where it is no, the divergence is Ariadne being itself, not a deficiency to correct.

The systems considered here are:

- **PBRT-v4**: an unusually transparent reference implementation of physically based rendering with a manually engineered GPU wavefront path tracer;
- **Mitsuba 3**: a retargetable, differentiable rendering system organized around variants, JIT compilation, plugins, and traversable scene parameters;
- **LuisaRender and LuisaCompute**: a high-performance renderer and embedded kernel DSL built around a layered compiler/runtime model for stream processors;
- **Falcor**: a real-time research framework whose render-graph and pass-composition model is useful for thinking about experimental pipelines.

These systems solve different problems. Ariadne should not copy one of them wholesale. The useful goal is to extract enduring patterns, identify tradeoffs, and record questions that should inform Ariadne's prototypes.

---

# 1. High-level comparison

| System      | Primary architectural strength                      | Particularly relevant lesson for Ariadne                                                |
| ----------- | --------------------------------------------------- | --------------------------------------------------------------------------------------- |
| PBRT-v4     | Explicit hybrid wavefront GPU engineering           | Make queues, state movement, fusion, and bandwidth visible and deliberate               |
| Mitsuba 3   | Retargetable variants and differentiable simulation | Separate logical algorithms from compiled execution types and parameter graphs          |
| LuisaRender | Host-language DSL, IR, and unified GPU runtime      | Treat shader generation, resource use, and backend execution as compiler/runtime layers |
| Falcor      | Composable render passes and render graphs          | Separate the internal transport scheduler from the external experiment pipeline         |

Ariadne's likely synthesis is:

> A TypeScript-described logical rendering experiment compiled into a specialized, observable WebGPU execution plan, using hybrid wavefront transport internally and a composable experiment graph externally.

---

# 2. PBRT-v4

## What PBRT-v4 demonstrates

PBRT-v4's GPU renderer is especially valuable because the implementation and book expose concrete engineering decisions rather than presenting the GPU as a black box.

Its GPU path tracer uses a wavefront architecture, but it does not decompose every conceptual operation into an independent kernel. Some stages are fused to avoid writing and rereading large amounts of path state. This is a critical lesson: wavefront execution is a spectrum of decompositions rather than a categorical opposition to megakernels.

PBRT also uses typed queues, generated structure-of-arrays utilities, explicit material classification, compact hit information, and a shared mathematical core across CPU and GPU where practical.

## Lessons for Ariadne

### 2.1 Logical stages should not equal physical kernels

Ariadne may describe propagation, classification, material evaluation, direct lighting, continuation sampling, and accumulation as separate logical stages. The compiled renderer should be free to fuse some of them.

The right question is not whether an operation is conceptually distinct. It is whether a kernel boundary improves coherence enough to justify:

- storing intermediate state;
- dispatch overhead;
- additional resource barriers;
- loss of registers and cache locality.

This supports a compiler model in which an integrator declares a semantic graph and the renderer chooses a physical dispatch graph.

### 2.2 Data movement must be a first-class cost

PBRT's discussion of wavelengths and queue state illustrates that a clean logical ownership model can perform badly if later access becomes incoherent. Values needed by almost every stage may be cheaper to carry through hot work records than to gather indirectly through pixel or path indices.

Ariadne should distinguish:

- hot state carried directly in work items;
- persistent path state accessed by path ID;
- pixel/sample state;
- stable scene data;
- reconstructible data that should not be stored.

Every queue schema should be profiled not only by arithmetic cost but by bytes read and written.

### 2.3 Generate GPU layouts from declarative schemas

PBRT's generated SOA facilities suggest a natural TypeScript direction. Ariadne can define records once and generate:

- WGSL declarations;
- AOS or SOA layouts;
- TypeScript byte offsets and alignment metadata;
- queue accessors;
- inspection and serialization support.

SOA should not be universal. Layout should be selected based on expected access coherence for each queue or persistent data set.

### 2.4 Keep traversal payloads compact

Traversal should return a compact hit record containing only what is needed to identify and reconstruct the interaction. Full shading frames, UV derivatives, material interfaces, and differential data should be materialized later and only when needed.

This is particularly important in WebGPU, where storage-buffer bandwidth may dominate a decomposed pipeline.

### 2.5 Skip irrelevant stages

A scene without media should not execute empty medium stages. A configuration without temporal history should not allocate or update history resources. Feature pruning should be part of renderer compilation.

### 2.6 Avoid CPU-dependent queue control

PBRT documents the inefficiency that arises when the CPU launches kernels without knowing whether GPU queues are empty. Ariadne should exploit queue counters and indirect dispatch where WebGPU permits it, while preserving debuggability.

## Questions for Ariadne inspired by PBRT

- What is the smallest useful initial wavefront decomposition?
- Which fields belong in hot queue state?
- Which logical stages should be experimentally fusible?
- Can every queue report bytes moved and active-item counts?
- Can queue-dependent dispatch remain GPU-resident?
- Which scene features should prune stages and state fields?

---

# 3. Mitsuba 3

## What Mitsuba 3 demonstrates

Mitsuba 3 is less a single fixed renderer than a retargetable rendering system. The same high-level implementation can be instantiated across scalar, vectorized, CPU, GPU, spectral, polarized, and differentiable variants.

Its Dr.Jit foundation records computation, specializes it, and produces executable kernels. Mitsuba also exposes scene parameters through traversal and dependency mechanisms, making editing and differentiation renderer-wide concerns rather than isolated features.

Its testing culture is equally important: plugins and samplers can be tested statistically, and variants form a matrix across which behavior is checked.

## Lessons for Ariadne

### 3.1 Separate logical types from physical types

Ariadne should avoid allowing `vec3f` or a particular packed path record to become the conceptual definition of radiance, spectrum, or path state.

The logical renderer should speak in terms such as:

- `TransportValue`;
- `Spectrum`;
- `PathVertex`;
- `Density`;
- `Measurement`.

The compiled variant chooses the concrete WGSL representation.

### 3.2 Variants should be explicit and testable

Potential Ariadne variant dimensions include:

- RGB versus spectral;
- hero wavelength versus packet;
- surfaces versus media;
- standard versus diagnostic path state;
- portable versus enhanced device capabilities;
- Euclidean versus experimental propagation;
- ordinary versus differentiable transport.

Variants should not be accidental combinations of preprocessor flags. They need stable keys, capability declarations, compilation caches, and a test matrix.

### 3.3 Scene parameters need stable identity and dependencies

A scene edit should identify exactly what derived data becomes stale. Examples:

- changing roughness updates a material parameter buffer;
- changing an instance transform updates transform data and top-level bounds;
- changing mesh vertices invalidates geometry, normals, bounds, and acceleration structures;
- changing a spacetime parameter may invalidate propagator data, path-guiding caches, or temporal history.

This dependency system is valuable even before automatic differentiation is implemented.

### 3.4 Differentiability is a cross-cutting execution mode

Mitsuba's design warns against treating inverse rendering as a separate small feature. Differentiation reaches into scene parameters, scattering, geometry, sampling, replay, and execution.

Ariadne need not implement AD early, but should preserve:

- stable parameter identities;
- deterministic path replay;
- derivative boundaries;
- correlated sampling;
- propagation differentials;
- explicit cache invalidation.

### 3.5 Statistical tests should validate samplers and PDFs

A declared PDF and its sampling routine can each look plausible while disagreeing. Ariadne should include distribution-level tests for BSDFs, phase functions, lights, wavelength samplers, and medium events.

Image-level statistical comparisons are also useful because individually correct components may interact incorrectly.

## Questions for Ariadne inspired by Mitsuba

- Which aspects belong in compile-time transport variants?
- How many variants can be supported without combinatorial chaos?
- What parameter graph is needed before differentiable rendering?
- Can CPU reference and GPU variants share generated definitions?
- What statistical tests run for every scattering or endpoint plugin?
- What concrete need would justify a richer traced computation graph?

---

# 4. LuisaRender and LuisaCompute

## What Luisa demonstrates

LuisaRender is built on LuisaCompute, which provides an embedded C++ kernel DSL, JIT compilation, a unified runtime, and backend abstraction. The key architectural contribution is layered separation:

1. host-language expression of computation;
2. an intermediate representation;
3. compilation and specialization;
4. a resource and command runtime;
5. backend-specific execution.

This is philosophically close to Ariadne's desired TypeScript/WGSL relationship, although WebGPU and browser deployment impose different constraints.

## Lessons for Ariadne

### 4.1 Treat shader construction as compilation

Ariadne should do more than concatenate strings. Even an initial lightweight system should have:

- a WGSL module dependency graph;
- declared exports and imports;
- generated binding layouts;
- stable variant keys;
- feature pruning;
- source mapping and readable errors;
- pipeline caching.

A full custom IR is not necessarily justified at the beginning. The important lesson is to create a clean compilation boundary so that richer analysis can be added later.

### 4.2 Separate renderer compiler and GPU runtime

The compiler answers:

- which kernels exist;
- what their schemas are;
- what resources they require;
- what features are active;
- which stages are fused.

The runtime answers:

- which physical buffers and textures exist;
- when resources are resized or pooled;
- how commands are encoded;
- how dispatches are profiled;
- how device limits and capabilities are handled.

Mixing these responsibilities will make experimentation harder.

### 4.3 Resource-use declarations can improve safety and tooling

Each pass or kernel node should declare reads, writes, queue inputs, queue outputs, and capability requirements. This supports validation, lifetime planning, telemetry, and future graph transformations.

### 4.4 Delay a custom IR until concrete needs appear

A custom intermediate representation might eventually support:

- type-safe module composition;
- automatic differentiation;
- kernel fusion;
- backend portability;
- layout transformation;
- closure specialization;
- static resource-use analysis.

But building one prematurely would consume the project. Begin with transparent WGSL modules, generated schemas, and explicit compilation records. Keep a list of limitations that could later justify an IR.

## Questions for Ariadne inspired by Luisa

- What is the minimum useful shader-module interface system?
- Can schemas generate both TypeScript and WGSL definitions?
- What does a compiled renderer plan contain?
- Should resource-use declarations be mandatory?
- Which graph transformations are worth automating?
- At what point does source composition become insufficient?

---

# 5. Falcor

## What Falcor demonstrates

Falcor is designed as a productivity-oriented real-time rendering framework. Its most relevant pattern for Ariadne is the render graph: path tracing is one pass that can be composed with accumulation, denoising, visibility, analysis, and display passes.

Falcor is more closely tied to native graphics APIs and hardware ray tracing than Ariadne can initially be, so its internal traversal choices are less transferable. Its experiment-composition model is highly transferable.

## Lessons for Ariadne

### 5.1 Distinguish two graph levels

Ariadne needs an internal transport graph:

```text
path generation -> propagation -> scattering -> connection -> accumulation
```

It also needs an external experiment graph:

```text
scene update
    -> transport renderer
    -> variance or diagnostic analysis
    -> guiding/training update
    -> denoising
    -> developer/display transform
    -> export
```

These should not be conflated. An integrator should not own every downstream image-processing or experimental pass.

### 5.2 Treat denoisers and learned systems as replaceable consumers

A denoiser may require color, albedo, normals, depth, motion, variance, and confidence. These should be declared measurement outputs rather than hardwired into the core tracer.

The same applies to neural training, reservoir history, guiding updates, and diagnostic visualizations.

### 5.3 Research configurations should be serializable

An external graph makes it possible to save a complete experiment: renderer variant, passes, resources, parameters, and outputs. This matters for reproducibility.

## Questions for Ariadne inspired by Falcor

- What is the boundary between a transport integrator and an experiment pass?
- Which outputs are generic measurement channels?
- How are persistent pass resources versioned?
- Can an experiment graph be serialized and reproduced?
- How are pass compatibility and capability requirements checked?

---

# 6. Cross-cutting recommendations

## 6.1 Compile experiments, not merely shaders

The central synthesis is:

```text
Logical experiment
    scene + transport profile + propagator + integrator + measurements

        -> renderer compiler

Compiled execution plan
    data schemas + queue graph + kernels + bindings + capabilities

        -> WebGPU runtime

Execution and observation
    resources + dispatches + telemetry + outputs + replay data
```

The compiled plan should be inspectable. It should answer:

- which features were selected;
- which kernels were generated;
- which stages were fused;
- what each queue stores;
- what each pass reads and writes;
- what device capabilities are required;
- what persistent state is owned;
- what validation modes are available.

## 6.2 Generated schemas are a high-leverage early investment

A schema system can unify:

- WGSL and TypeScript layouts;
- AOS/SOA experimentation;
- queue definitions;
- path-state profiles;
- compact hits;
- diagnostics;
- binary export and replay.

This is likely more immediately valuable than a general shader AST or compiler IR.

## 6.3 Make profiling and observability structural

Every dispatch node should have:

- stable identity and label;
- category;
- declared inputs and outputs;
- queue counts;
- timing measurements;
- failure counters;
- optional byte-traffic estimates.

Every integrator should be able to attribute contributions to strategies and path classes.

## 6.4 Preserve a reference execution route

A scalar or TypeScript reference need not match the GPU's performance architecture. It should provide an understandable executable definition of spectra, scattering, densities, path construction, and propagation.

Single-path replay is the bridge between the optimized wavefront implementation and the reference.

## 6.5 Use variants as experiments rather than permanent products

Early variants can answer architectural questions:

- AOS versus SOA;
- megakernel versus hybrid wavefront;
- carried versus gathered state;
- hero wavelength versus packet;
- specialized materials versus closures;
- CPU-controlled versus indirect queue dispatch.

The renderer compiler should make such comparisons possible without forking the entire renderer.

## 6.6 Avoid importing native-renderer assumptions blindly

PBRT, Mitsuba, Luisa, and Falcor can rely on native capabilities that WebGPU may not expose portably, including hardware ray queries, broad pointer-like resource models, richer atomics, or sophisticated JIT systems.

Ariadne should copy their abstractions only when those abstractions still make sense under WebGPU's execution and binding model.

## 6.7 Keep arbitrary propagation central

Most existing renderer architectures assume Euclidean straight segments at deep levels even when their material and integrator systems are modular.

Ariadne's distinctive requirement is that connection, geometric spreading, visibility, reverse density, and differential propagation all belong to the propagation layer. This should be used as a test when borrowing any abstraction:

> Does this design still make sense if a path segment is a numerically integrated trajectory with several possible endpoint connections?

---

# 7. Tips to record in Ariadne's planning documents

1. Separate logical renderer configuration, compiled execution plan, and GPU runtime.
2. Generate work-record layouts from declarative schemas.
3. Select AOS, SOA, or hybrid layouts per access pattern rather than globally.
4. Carry frequently accessed hot state; gather cold state; reconstruct derivable state.
5. Keep traversal hit records compact and materialize full interactions later.
6. Distinguish logical transport stages from physically fused kernels.
7. Use GPU queue counters and indirect dispatch where practical.
8. Separate the internal transport graph from the external experiment graph.
9. Give logical scene and parameter objects stable identities independent of packed indices.
10. Build a dependency graph for scene updates and cache invalidation.
11. Make transport and device variants explicit, keyed, and testable.
12. Validate sampling routines statistically against their declared PDFs.
13. Require profiling and resource-use metadata on dispatch nodes.
14. Maintain a deterministic scalar/reference route and single-path replay.
15. Begin with a transparent WGSL module graph; introduce a custom IR only in response to concrete limitations.
16. Treat advanced algorithms as tests of abstractions rather than isolated feature additions.
17. Evaluate every borrowed design against arbitrary, potentially multivalued numerical propagation.

---

# 8. Suggested follow-up source audits

This first comparison is architectural. Deeper audits should examine concrete code and data flow in the following areas:

## PBRT-v4

- queue definitions and generated SOA support;
- `WavefrontPathIntegrator` state placement;
- material classification and evaluation;
- wavelength-state movement;
- compact hit reconstruction;
- GPU profiling and launch abstractions.

## Mitsuba 3 / Dr.Jit

- variant definitions and type propagation;
- plugin interfaces for BSDFs, emitters, sensors, and integrators;
- parameter traversal and update propagation;
- differentiable path replay;
- statistical testing infrastructure;
- wavefront versus megakernel generation choices.

## LuisaRender / LuisaCompute

- DSL expression capture;
- intermediate representation;
- resource and command abstractions;
- bindless and polymorphism strategies;
- renderer data layouts and scheduling;
- profiling and backend specialization.

## Falcor

- render-graph compilation;
- pass resource declarations;
- persistent history resources;
- path-tracer output channels;
- experiment serialization and scripting.

Other systems worth a later pass include Blender Cycles, NVIDIA OptiX examples and RTX path-tracing research code, Intel OSPRay, Embree-based renderers, LuxCore, and recent differentiable/rendering research prototypes.

---

# 9. Primary sources

- PBRT-v4, _Wavefront Rendering on GPUs_: https://www.pbr-book.org/4ed/Wavefront_Rendering_on_GPUs
- PBRT-v4, _Mapping Path Tracing to the GPU_: https://www.pbr-book.org/4ed/Wavefront_Rendering_on_GPUs/Mapping_Path_Tracing_to_the_GPU
- PBRT-v4, _Implementation Foundations_: https://www.pbr-book.org/4ed/Wavefront_Rendering_on_GPUs/Implementation_Foundations
- PBRT-v4, _Path Tracer Implementation_: https://www.pbr-book.org/4ed/Wavefront_Rendering_on_GPUs/Path_Tracer_Implementation
- Mitsuba 3 Developer Guide: https://mitsuba.readthedocs.io/en/stable/src/developer_guide.html
- Mitsuba 3 variants: https://mitsuba.readthedocs.io/en/stable/src/key_topics/variants.html
- Mitsuba 3 scripting a renderer: https://mitsuba.readthedocs.io/en/stable/src/rendering/scripting_renderer.html
- LuisaRender project: https://luisa-render.com/
- LuisaRender source: https://github.com/LuisaGroup/LuisaRender
- LuisaRender paper: https://luisa-render.com/static/paper/paper.pdf
- Falcor source and overview: https://github.com/NVIDIAGameWorks/Falcor

---

# Guiding conclusion

> Ariadne should compile a logical rendering experiment into an observable, testable, device-specific execution plan while preserving the mathematical semantics needed by path-space algorithms and non-Euclidean propagation.
