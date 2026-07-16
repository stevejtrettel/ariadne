# Ariadne — The Transport Model

## What this document does

This is the conceptual heart: the objects Ariadne reasons about when it reasons about light, and the words it uses for them. Its job is to furnish the reader's mind — to make _path_, _vertex_, _segment_, _record_, _profile_, _propagator_, _transport value_, _density_, and _measure_ mean the same thing to a stranger as they mean to us — so that the planning conversation can proceed without re-inventing terms or talking past each other.

It settles vocabulary, not architecture. Wherever a real choice lives — how fat a record is, which fields a profile carries, whether paths are stored or reconstructed — this document names the choice and leaves it open. Read through the lens from the identity document: almost everything here is an _invariant_ (information the estimator must not lose), and almost every representational question is deferred to planning.

## Paths, vertices, segments

The object Ariadne transports is a **path**: an ordered sequence of **vertices** connected by **segments**. A vertex is an event — a sensor measurement, an emitter, a surface scattering, a medium scattering, a boundary transition between media, or a singular interaction. A segment is the transport between two adjacent vertices: the thing the propagator is responsible for.

This is deliberately the _mathematical_ framing, and it is the sense in which paths are first-class. A path is an object one can extend, connect to another path, replay, perturb, map to a different pixel or frame, differentiate, and evaluate under more than one construction strategy. The estimator's arithmetic is defined over whole paths, not over a loop that happens to mutate a ray.

It is worth stating plainly, because the platform document already implies it: this framing says nothing about storage. On the target machine a path in the common case is not a stored array of vertices at all — it is a lean streaming state plus the ability to reconstruct the rest. "Path is first-class" and "paths are usually not materialized" are both true, and the lens is what keeps them consistent. The vocabulary here is about what a path _is_, not how many bytes it occupies.

## Record and profile — the vocabulary of representation

Because the split between what light-transport _is_ and how it is _carried_ runs through everything, two words carry it explicitly.

A **record** is the representational unit that actually lives in a queue or buffer — the concrete bytes a stage reads and writes. A vertex is a mathematical event; a record is how some particular stage chooses to encode the state it needs. The two are not the same object, and one vertex may be encoded by different records in different contexts, or not encoded at all when it can be reconstructed.

A **profile** is a compiled selection of fields — a named choice of which pieces of information are materialized for a given purpose. A unidirectional path tracer's streaming state is one profile; the richer per-vertex state a bidirectional method needs is another; a preview mode is a third. Profiles are the mechanism by which representations stay lazy without the invariants being lost: the full vocabulary of possible fields is fixed, and each profile projects out the subset it needs. The common case pays only for what it uses; the rare case opts into more.

This document does not decide which fields belong to which profile, nor how records are laid out (AoS, SoA, hybrid — a question the platform document already showed has real teeth). It only fixes the words: _record_ for the concrete carrier, _profile_ for the compiled selection, so that the planning conversation has stable names for the thing it is actually deciding.

## Transport value — what flows along a segment

The **transport value** is the physical quantity carried along a segment: the spectral throughput, together with whatever else the active profile deems part of transported weight. It is spectral at bottom — a quantity over wavelengths, of which RGB is the degenerate three-sample case, never the foundation.

The important commitment is that the transport value is _additive_, not a runtime union of every possibility. A base spectral throughput is always present. Optical length or travel time, polarization state, and derivative components for differentiable transport are additional fields, switched on at compile time by the profile, not branches selected at runtime. This keeps the common profile's arithmetic free of dead code for capabilities it does not use — which, on an f32 SIMD machine where register pressure is real, is not a stylistic nicety. The design space of spectral representations (hero wavelength, small packets, denser references) and of which additional components compose is genuinely open; the vocabulary — "transport value," additive, spectral-first — is what is fixed.

## Density and measure — the bookkeeping that makes estimators possible

Every path a strategy constructs has a **density**: the probability, under that strategy, of having produced it. The Monte Carlo estimate depends on both the path's physical contribution and this construction density, and the two must be kept conceptually distinct — **throughput** is transported physical weight, **density** is how likely the construction was. Collapsing them (carrying only pdf-divided throughput) is the shortcut that forecloses the advanced estimators, so Ariadne keeps them separate.

A density is meaningless without its **measure** — the space with respect to which it is a density. Solid angle, surface area, volume, discrete choice, wavelength, distance along a segment: these are different measures, and a probability expressed in one is not comparable to a probability expressed in another. Every sampled operation reports its density _and_ its measure. Advanced path-space algorithms require densities from different strategies to be expressed in a common canonical measure — surface vertices in area measure, medium vertices in volume measure — and the conversions between measures are not free bookkeeping: they carry geometric Jacobian factors that the propagator supplies. This is precisely where the density-and-measure system meets the propagator, and it is why both belong in the same vocabulary.

Two further commitments, both invariants. Each suitable vertex can express **forward and reverse** construction densities — the probability of building the path in each direction — because bidirectional and symmetric estimators need both. And **delta events** (perfect specular interactions, point emitters, pinhole sensors) are marked categorically, not assigned fictional continuous densities; pretending a delta is a smooth density is a subtle bias, and the type system should make the distinction visible rather than papered over.

## Propagator — how transport moves, kept separate from what happens at events

A **propagator** answers a different question from a material. A material (a scattering model) says what happens to light _at_ a vertex. A propagator says how light moves _between_ vertices — how a segment is traced, whether and how two vertices can be connected, what the transmittance along a segment is, and what geometric derivatives the segment induces.

Euclidean straight-line propagation is one propagator. Homogeneous and graded-index optics, constant-curvature geodesics, general Riemannian and relativistic trajectories, and flows defined by the user are others, some of them traced by numerical integration rather than closed form. The same material, integrator, and density machinery is meant to run over any of them. That is the project's defining separation, restated here in vocabulary terms so the reader carries it into every later discussion.

The separation has a consequence the reader should meet now rather than later, because it colors what "a path" can even mean in a general propagator. Between two vertices there need not be a unique connecting segment. There may be none, exactly one, or several, and finding one may require solving a boundary-value problem numerically. So **connection is a propagator-provided operation permitted to fail or to return a set** — not the guaranteed subtraction-and-shadow-ray it is in flat space. Whoever needs a connection asks the propagator; the propagator reports success, failure, or multiplicity, along with the density and Jacobian of whatever it found. This is what makes strongly curved propagators and connection-based estimators fail to compose for free, and it is a live tension the planning conversation inherits rather than a solved problem this document can hand over.

## Reconstruction — the thread that ties the lens together

One capability makes the lean-representation, first-class-path pair coherent rather than contradictory: because every stochastic decision is a deterministic function of an explicit sample coordinate (the replayable-sampling commitment), any path can be **reconstructed** from its coordinate alone. A path that streamed through the GPU as a minimal record can be rebuilt in full — every vertex, every density — by a diagnostic kernel or by a slow, deliberately-simple reference implementation, given only the key that produced it.

This is why the common case does not need to store fat paths, and why "paths are first-class" costs nothing at the representation level in that case: the full object is always recoverable on demand, so it need not be resident. Reconstruction is the escape hatch that lets the invariants be preserved absolutely while the representations stay lazy — the identity document's discipline, made mechanical. The details of the sample coordinate (its dimensions, how they are assigned along variable-length paths, which sampler backends stand behind it) are open questions for planning; that reconstruction _is possible and load-bearing_ is the fixed commitment.

## What is fixed here, and what is not

Fixed: the objects and their names. Path, vertex, segment as the mathematical decomposition. Record and profile as the representational vocabulary. Transport value as the additive, spectral-first carried quantity. Density and measure as inseparable, with forward/reverse densities and categorical delta events as invariants. Propagator as the separate system governing motion and connection, with connection allowed to fail or multiply. Reconstruction as the bridge that reconciles lean representations with first-class paths.

Not fixed, and left for the plan: which fields each profile carries; how records are laid out in memory; which spectral representation is the working one; how sample coordinates are structured; how connection is solved for any given propagator; and every other question the decision-space document lays out. The vocabulary exists so that those decisions can be argued precisely, not so that they are made here.
