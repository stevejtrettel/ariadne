# Ariadne — The World It Runs In

## Why this document exists, and why it comes second

Most of what a well-read renderer designer knows is platform-agnostic transport theory, and that knowledge transfers to Ariadne intact. What does _not_ transfer reliably is how those ideas land on this particular machine. WebGPU is not OpenGL, not CUDA, not Vulkan, and instincts carried from any of them will actively mislead: they will suggest recursion that does not exist, manual barriers that are not needed, float atomics that are not there, and memory layouts that silently waste a quarter of their bandwidth.

So this document is the _physics of the medium_ — what WebGPU makes cheap, what it makes costly, and what it makes impossible. It comes before the transport model on purpose. A design conversation about queues, records, and accumulation is only honest if it is grounded in the machine those things actually run on; otherwise it describes a platonic renderer that a later document quietly contradicts. Read this and the rest of the set can speak concretely.

None of this is a rule to be obeyed for its own sake. It is terrain. The architecture is downstream of the terrain.

## The execution model, and why it forces wavefront

WebGPU compute runs as a large number of threads (invocations) grouped into workgroups, executed on hardware that is fundamentally SIMD: threads march in lockstep within a hardware group. Two facts follow, and they shape everything.

First, **divergence is expensive**. When threads in a lockstep group take different branches — some hit glass, some hit diffuse, some have terminated — the group runs the union of their paths, and the effective width collapses toward the most divergent member. Register pressure, likewise, is set by the union of all code paths a kernel might take. A single kernel that does intersection _and_ every material _and_ every medium is maximally divergent and maximally register-hungry. This is the core argument for splitting transport into stages that each process _coherent_ work.

Second, and decisively, **WGSL has no recursion and no dynamic stack**. There is no ray-query hardware API to lean on and no way to write the textbook recursive path-tracing integrator. A path cannot be a call stack. It must be a _record_ — an entry in a buffer — that flows through a sequence of kernel launches, each launch advancing many paths by one stage. This is not a stylistic preference for wavefront; it is what the machine permits. The wavefront architecture in the rest of this set is the shape the platform hands you, not an optimization layered on top.

## Queues, and how they size themselves without the CPU

If paths are records flowing through stages, the stages communicate through **queues**: storage buffers holding work items, each with an integer atomic counter. Appending is `let slot = atomicAdd(&count, 1u);` followed by a write at `slot`. That single primitive — atomic-append to a buffer — is the substrate of the whole architecture.

The hard part is that each stage must launch roughly as many threads as the previous stage produced items, and that count was computed _on the GPU_. The instinct is to read the counter back to the CPU to size the next dispatch. **Do not.** WebGPU buffer mapping is asynchronous; a readback drains the pipeline and costs a frame or more of latency. Per bounce, that is fatal.

The mechanism that avoids it is **indirect dispatch**. `dispatchWorkgroupsIndirect` reads its `[x, y, z]` workgroup counts from a buffer rather than from a CPU-supplied number. So the pattern that repeats everywhere is: kernels atomically append to queues; a trivial one-thread "setup" kernel reads a queue's counter and writes `[ceil(count / workgroupSize), 1, 1]` into a small indirect-args buffer; the next stage dispatches from that buffer. Count, convert, dispatch — chained, entirely on the device.

The payoff reframes how a frame is driven. If the number of bounce iterations is fixed rather than data-dependent, the _entire frame's_ dispatch graph — every bounce, every stage — can be recorded into one command encoder up front and submitted once. The GPU resolves all the data-dependent sizes internally through the indirect buffers. There is no CPU synchronization inside the frame. Making the outer loop data-dependent (stop early when the live-path queue empties) is a later refinement; the grounded default is a fixed iteration count with stages that cheaply do nothing when their queue is empty.

A related economy: explicit stream compaction (a parallel prefix-scan to close the gaps left by terminated paths) is often unnecessary. If a stage only _appends survivors_ to a fresh output queue, that queue is dense by construction. Double-buffer the live-path queue and the compaction is free. The scan becomes necessary only when an algorithm forces you to keep an index array dense while other arrays remain indexed by original identity — a later concern, not a foundational one.

## No float atomics — the one that reshapes accumulation

WGSL's atomics operate on `u32` and `i32` only. There is no portable atomic add on floats. This is the platform fact most likely to surprise, and it reshapes how contributions are accumulated — but less often than one might fear, so the right response is a tiered strategy, not a single universal workaround.

**Most accumulation needs no atomic at all.** In a forward path tracer, each sample owns its pixel for a pass; writing the film is a plain store, or a read-add-store across passes, with no contention. The problem appears only when many writers map to one output cell _within a single pass_ — splatting. That is light tracing, the light-subpath side of bidirectional path tracing, MLT, and photon/density accumulation. It is a property of specific algorithms in the envelope, not of the core, and can be faced when those algorithms are.

When contention is genuine, three tools, in order of preference:

- **Sort-then-reduce** is the preferred path for anything that must be both contended and deterministic. Emit contributions as `(cellId, value)` records into a queue (the append pattern again), radix-sort by cell, and segment-reduce so all contributions to a cell sum in a fixed order with no contention. It costs passes but is fully deterministic and composes cleanly with the wavefront architecture. Because Ariadne treats reproducibility as an invariant, this — not an atomic — is the intended accumulation strategy for the bidirectional and density-estimation methods.
- **Fixed-point integer atomics** quantize the value to a scaled integer and use the real hardware `atomicAdd` on `i32`. Fast under contention and deterministic, because integer addition is associative. The catch is dynamic range: 32 bits total (there are no 64-bit atomics), so unbounded HDR radiance can overflow or lose precision. Excellent for bounded quantities — counters, occupancy grids, clamped AOVs — risky for raw radiance.
- **A compare-exchange emulation** of float add, via `atomicCompareExchangeWeak` and bitcasting in a retry loop, is the general fallback. It is correct anywhere, but it serializes under heavy contention and — critically — it is _order-nondeterministic_: floating-point addition is not associative and the atomic ordering across threads is arbitrary, so results vary in the last few bits run to run. That quietly violates the reproducibility invariant, so it is acceptable for casual AOVs and telemetry but _not_ for a film that promises bit-exact replay.

The meta-point: do not build the architecture on a dependency on native float atomics. The portable surface is the three techniques above, and the determinism-respecting default is sort-then-reduce.

## Memory layout is a first-class concern here

Two layout facts have sharp teeth on this platform.

**`vec3<f32>` is 16-byte-aligned in storage buffers.** An `array<vec3f>` therefore has a 16-byte stride: every position and direction silently wastes a quarter of its footprint to padding. For hot per-bounce records where bandwidth is the bottleneck, that is not tolerable. The idiomatic fix is to commit to `vec4` and pack something real into the fourth lane (a scalar throughput term, a wavelength, a flag word), or to store flat `array<f32>` and index by hand. This is a decision to make deliberately and up front, not a padding cost to discover in a profiler later.

**Storage buffers per shader stage are budgeted, with a low guaranteed floor.** The baseline WebGPU guarantee is 8 storage buffers per stage; many adapters allow more, but the architecture should be designed against the floor. This directly constrains how far state can be split into structure-of-arrays form: full SoA means one buffer per field, and a dozen fields across several queues blows the budget immediately. The resolution is hybrid chunking — cluster fields that are accessed together into a shared buffer, so a kernel binds a few coherent buffers rather than a dozen single-field ones. Which fields cluster is a per-queue layout decision driven by access pattern, and it is exactly the kind of representational choice the identity document says should stay lazy and vary by use.

## f32 arithmetic, and the robustness it demands

WGSL is primarily an `f32` environment. There is no portable `f64`. For a renderer that intends to handle large scale ratios, long numerically-integrated trajectories, grazing intersections, and deep paths, single precision is a constraint to plan around, not a detail. It implies explicit conventions — origin rebasing, local frames, scene normalization, compensated accumulation, logarithmic storage of long products, adaptive integration with error estimates, and honest failure reporting — and it implies maintaining a higher-precision CPU reference to compare against. The relevant point for planning is that these are not optional polish; f32 is the medium, and numerical discipline is how the medium is made to behave.

## Optional capabilities: detect, never require

Some features that would help — subgroup operations, `f16` — exist but are not guaranteed across devices. Treat them as capabilities to _detect at runtime and exploit when present_, never as requirements the design depends on. A device-profile notion (a portable floor, an enhanced tier, an experimental tier) belongs in the architecture so that optional features accelerate without becoming load-bearing. Designing against the enhanced tier and discovering the floor later is a rewrite; designing against the floor and lighting up extras opportunistically is not.

## Synchronization: the platform does more for you than Vulkan does

Unlike explicit APIs, WebGPU tracks read/write hazards on resources and inserts the necessary synchronization between passes automatically, including the write-then-read on an indirect-args buffer produced by a setup kernel and consumed by the next dispatch. You generally do not hand-place barriers. The one place to stay careful is coherence between multiple dispatches _within a single compute pass_; the safe default is to let pass boundaries carry the synchronization and to confirm the finer guarantees against the current specification before relying on same-pass chaining. This is a small caveat, but it is the kind of thing a Vulkan-shaped instinct will get wrong in the pessimistic direction (adding ceremony that is not needed) and a naive instinct will get wrong in the optimistic one (assuming ordering that is not promised).

## The shape of it

Pulled together, the medium says: paths must be records, not stacks; stages must size themselves through indirect dispatch, not readback; accumulation under contention wants sorting, not float atomics; layout and precision are first-class design concerns, not afterthoughts; and the fancy hardware features are bonuses, not foundations. Every architectural choice downstream is made against this terrain. When a proposal seems to assume a friendlier machine — recursion, cheap readback, float atomics, free `vec3` packing, `f64` — that is the signal to stop and re-ground here.
