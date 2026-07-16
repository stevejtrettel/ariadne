# Ariadne — Identity and Stance

## What Ariadne is

Ariadne is a research renderer: a programmable laboratory for light transport, built natively on TypeScript, WebGPU, and WGSL. Its purpose is not to ship one production path tracer but to make it cheap to _ask questions_ about transport — about integration algorithms, material models, propagation laws, and the geometry of the space light moves through.

Its defining bet is that the parts most renderers weld together should come apart. A **scattering model** says what happens to light at an event. A **propagator** says how light moves between events. Euclidean straight-line propagation is then one propagator among many, rather than the definition of rendering — the same transport and material machinery should eventually run over optical media, hyperbolic and spherical geodesics, and relativistic null geodesics integrated numerically. Most renderers cannot even phrase that question. Ariadne is built so that it is the natural thing to phrase.

## How to read this set

These documents describe a **worldview**, not a workplan. They exist to do two jobs. First, to give a reader arriving with no prior context enough of Ariadne's mind that they can sit down and help _design_ it well — knowing which commitments are settled, which questions are deliberately open, and how the project thinks about the difference. Second, to serve as an anchor to return to once implementation is underway and some local pressure is tempting a compromise: the place that answers "why did we want it this way?"

Nothing here is a specification. The plans, milestones, and concrete choices come later and live elsewhere. If a statement in these documents reads like a dated tactical decision ("use N wavelengths," "cap at K bounces"), treat it as a mistake to be removed, not a commitment to be honored. The durable material is the reasoning and the invariants; the tactics are for the plan we write, not the worldview we write from.

Read the documents in order. Each assumes only the ones before it.

## The lens: invariants versus representations

This is the single idea to read everything else through, so it comes first.

There are two very different kinds of statement one can make about a renderer, and conflating them is the most common way a design like this goes wrong.

An **invariant** is _mathematical information the estimator is not allowed to lose_. Forward and reverse construction densities. The measure a density is expressed in. The wavelengths a path carries and their probabilities. The Jacobian that a propagator's geometry induces between one measure and another. Whether an event was a delta interaction or a continuous one. These are not implementation conveniences; they are the content that advanced light-transport algorithms are _made of_. Throw one away and a whole class of estimators becomes impossible or silently biased.

A **representation** is _a data structure or code layout chosen to carry that information efficiently on a particular machine_. Whether a path is stored as an explicit array of vertices or streamed as a single mutating record. Whether state is packed AoS or SoA. How many bytes ride in a queue. Which fields are resident and which are reconstructed on demand. These are free to vary, per algorithm and per device, and _should_ vary, because the cheapest representation for a unidirectional path tracer is not the cheapest one for bidirectional path tracing.

The discipline Ariadne holds itself to: **preserve the invariants absolutely; keep the representations lazy.** Every design conversation should be able to name which side of this line a given piece of state falls on. When the two are confused, you get the characteristic failure of ambitious renderers — the mathematical requirement "a path carries its densities" hardens into the representational mistake "every ray drags a fat vertex record through every bounce," and the common case pays, in bandwidth, for machinery only the rare case uses.

Concretely: "paths are first-class objects" is a statement about invariants. A path is the object we connect, mutate, replay, and differentiate; the ray-mutating loop is incidental to the mathematics. It is emphatically _not_ a statement that paths are stored as fat blobs. In the common case a path is a lean streaming record plus the ability to reconstruct everything else on demand. Both things are true at once, and the lens is what keeps them from contradicting.

## Durable commitments

These are the positions that make Ariadne _this_ project. They are settled, in the sense that we plan _from_ them rather than _about_ them. The reasoning matters as much as the commitment.

**Propagation is separate from scattering.** Stated above; it is the reason the project exists. The cost is real and should not be hidden: once propagation is general, connecting two path vertices is no longer a subtraction and a shadow ray but potentially a boundary-value problem with zero, one, or many solutions. Ariadne accepts that connection is a propagator-provided operation permitted to fail or return a set, and accepts the consequence that bidirectional methods and strongly curved propagators do not compose for free.

**Transport is spectral, and geometry is not assumed Euclidean.** Materials, emitters, media, and sensors are not permanently three-component RGB quantities; RGB is the degenerate case of a spectral profile, not the foundation. Likewise the ambient geometry is a choice, not a constant. Neither of these is an exotic add-on bolted to an RGB Euclidean core — they are the shape of the core.

**Every stochastic decision is replayable.** Randomness is a deterministic function of an explicit, stable sample coordinate, not hidden PRNG state threaded through materials and integrators. This one commitment pays for itself many times over — deterministic debugging, correlated comparisons, mutation-based methods, distributed rendering, differentiation — and it is cheap to honor from the start and brutal to retrofit. It also means a path is reconstructable from its key alone, which is what lets the lean representation coexist with first-class paths.

**Probability semantics are explicit.** Every sampled operation reports its density _and the measure that density lives in_. Every suitable vertex can express forward and reverse construction densities; delta events are marked categorically rather than assigned fictional continuous densities. This is the foundation the whole advanced-estimator envelope stands on.

**Execution is wavefront-native.** Not as a later optimization but as the starting shape, because the target machine leaves little choice (the next document explains why). A path is a record flowing through stages, not a thread running a recursive loop.

**The renderer can explain itself.** Path replay and inspection, sample inspection, density and throughput traces, queue telemetry, strategy attribution, and correlated CPU/GPU comparison are part of the scientific instrument, not optional debugging niceties. A deterministic, slow, obviously-correct reference path is maintained _alongside_ the fast one, on purpose, permanently.

## Center of gravity, and the envelope around it

Ariadne's long-term scope is large: bidirectional path tracing, vertex connection and merging, primary-sample-space and path-space MLT, path guiding, manifold methods, reservoir reuse, differentiable and inverse rendering, learned estimators, and transport under non-Euclidean and relativistic propagation. All of that is real ambition and belongs in the picture.

But it is the **envelope** — the set of things the architecture must not accidentally make impossible — not the near-term surface. The center of gravity, the thing everything else is in service of and validated against, is humbler and must be treated as the protagonist: **spectral, unidirectional path tracing running well on a wavefront GPU architecture, with replayable sampling and explicit densities.** That single vertical slice exercises most of the load-bearing machinery. Every exotic capability is a branch off that trunk.

The emphasis matters because emphasis is read as priority. A reader who meets pages of polarization and differentiable transport and one sentence on the forward tracer will reasonably conclude the project is _about_ the frontier, and will reach for generality by default — the exact instinct the invariants/representations lens exists to restrain. So: the frontier is named to protect what must remain possible. It is not the thing to build first, and where these documents dwell on it, that dwelling is about _keeping the door open_, not about walking through it early.

## What this set is not

It is not a specification, a milestone plan, or a task list. Its open questions are not gaps to be apologized for — they are content. A document that says "connection in a curved propagator is a boundary-value problem we have not solved" is teaching something more useful than any premature resolution would: it is transmitting how the project thinks and where the live uncertainty sits. The decision-space document later in this set is deliberately a _space_, because the deliberation is the point. Do not collapse it.
