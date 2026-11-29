# 11 — One glass interface: what each tracer estimates

**Status:** Implemented for the existing materials, CPU and GPU (2026-10-03).
The four originally failing single-interface checks now pass as ordinary tests.
This is the transport-convention and sample-return portion of
[design/10](10-measures-and-mis.md), not its entire mixture/type/MIS proposal.

**Finding and correction:** The camera tracer's smooth-dielectric weight was
correct for radiance. The light tracer applied that same weight to sampled
power, making a single transmission incorrect. Both now call the shared
material calculation with an explicit operation and divide the returned
scattering coefficient by the sampling density or probability.

## 1. Start with the physical crossing

Assume a smooth, stationary interface, positive real refractive indices,
unpolarized light, a fixed wavelength, and no absorption. Normals are geometric.
Here i and t mean **physical incident and transmitted sides**, irrespective
of which way an algorithm constructs a path. Angles are unsigned and measured
from the corresponding normal. Consider a transmitted direction below the
critical angle; total internal reflection has no transmitted branch.

Snell's law and its differential give

```latex
n_i\sin\theta_i=n_t\sin\theta_t,
\qquad
n_i\cos\theta_i\,d\theta_i=n_t\cos\theta_t\,d\theta_t.
```

Using dω = sinθ dθ dφ and preservation of azimuth up to a fixed rotation,

```latex
n_i^2\cos\theta_i\,d\omega_i
  =n_t^2\cos\theta_t\,d\omega_t.
```

At the same interface patch dA, radiance is defined by
dΦ = L cosθ dA dω. If F is Fresnel **power reflectance**, conservation of
power gives dΦ_t = (1 − F)dΦ_i. Consequently,

```latex
L_t=(1-F)\frac{n_t^2}{n_i^2}L_i.
```

The increase in radiance on entering glass represents angular compression;
it is not an increase in transmitted power. These are different measurements
of the same beam. This derivation agrees with the treatment in
[PBRT §9.5.2](https://pbr-book.org/4ed/Reflection_Models/Dielectric_BSDF#Non-SymmetricScatteringandRefraction).

## 2. Apply this to each estimator

A **light path** follows physical propagation. Its initial per-lane weight is

```latex
\beta_0=\frac{L_e\cos\theta_e}{p_Ap_\omega}.
```

This has the units of spectral power: it samples the emitted power measure.
It is not radiance. With the present uniform-area and cosine-direction
samplers, β₀ = π A L_e. Given an emitted sample and a transmission probability
q_t, the transmitted packet's multiplier must be (1 − F)/q_t. For the current
choice q_t = 1 − F, that multiplier is **1**. Reflection likewise has
multiplier F/q_r = 1. Snell's map changes the distribution of the packets;
an additional angular-compression factor would count that effect twice.

A **camera path** works backward from the direction whose outgoing radiance
is being evaluated. Let n_previous be the index on that known side and
n_next the index on the sampled continuation side. Physical light travels
from next to previous, so the transmission term in the radiance equation is

```latex
L_{\rm previous}
  =(1-F)\frac{n_{\rm previous}^2}{n_{\rm next}^2}L_{\rm next}.
```

Thus its sampled multiplier is
(1 − F)(n_previous/n_next)²/q_t, or **1/η_walk²** with the current proposal,
where η_walk = n_next/n_previous. Fresnel reflectance is equal for the
paired reverse directions at this reciprocal interface. The code computes
it from the known side, which is valid here.

The name `etaRel` in `Dielectric.sample` means η_walk. On a light path this
is the physical transmitted/incident ratio; on a camera path it is the
opposite ratio. Calling both of these simply “incident/transmitted” obscures
the distinction that determines the formula.

At normal incidence from air into index-1.5 glass, F = 0.04:

| Quantity                                                        | Correct value |
| --------------------------------------------------------------- | ------------: |
| Transmitted power / incident power                              |          0.96 |
| Transmitted radiance / incident radiance                        |          2.16 |
| Conditional transmitted light-packet multiplier                 |             1 |
| Conditional camera multiplier, camera in glass looking into air |          2.25 |

Both estimators use the same Snell and Fresnel physics. Their multipliers
differ because their weights represent different quantities.

## 3. The required shared material contract

Use the same outcome directions and the same sampling law P in both modes.
The measure K in design/10 represents the particular scattering operation
being estimated; it must include the transport convention. It cannot be
identified with power fractions independently of that convention.

For the current dielectric, with tint t per wavelength:

| Atomic quantity                  | Camera radiance operation | Forward power operation |
| -------------------------------- | ------------------------- | ----------------------- |
| Reflection mass                  | tF                        | tF                      |
| Transmission mass                | t(1 − F)/η_walk²          | t(1 − F)                |
| Current reflection probability   | F                         | F                       |
| Current transmission probability | 1 − F                     | 1 − F                   |

These are **atomic masses**, not ordinary solid-angle densities. The sample
must report its direction, scattering mass, and full sampling mass separately.
Their ratio is the multiplier; no extra cosine belongs on that ratio. At
total internal reflection only the reflected atom is sampled. Tint is the
existing phenomenological multiplier on both branches, not absorption through
a volume; the lossless conservation checks use t = 1.

Use an explicit convention such as `radiance` or `power` in the material
context, for sampling and evaluation. `importance` is the established renderer
name for the latter mode, but the code should state what the weight means.
The integrator must not repair a dielectric sample by recognizing its lobe
and secretly multiplying by η². The shared material calculation owns this
distinction. Lambertian and mirror formulas coincide in these modes under
the current geometric-normal model; that coincidence is not a general rule
for future materials or shading normals.

## 4. What the tests establish

[`single-interface.test.ts`](../../tests/reference/single-interface.test.ts)
checks the projected-solid-angle change of an annulus under the implemented
Snell map, then exercises the actual CPU estimators. Camera tests use a
single interface and emitter, both travel directions, normal and oblique
incidence, and an index-matched control. They enumerate the two Fresnel
branches and recover the radiance derived above.

The light fixture has an emitter, one interface, and a diffuse receiver on
the transmitted side. A camera on that side sees the receiver directly. The
emitted sample is fixed at normal incidence; the expectations below are over
the Fresnel choice **conditional on that emission sample**, not an integral
over all emission angles. There is no exit crossing and no roulette. Passing
topology checks verify the intended interface, transmission, receiver, and
single deposited splat independently of the numerical assertions.

With emitter area 4, radiance 2, receiver albedo 0.6, camera focal length and
film area 1, and an axial receiver distance of 1/2, the correct branch-averaged
splat is 0.96 × 4 × 2 × 0.6 × 4 = **18.432**.

| Physical crossing | Correct transmitted power fraction | CPU value before correction | Splat before correction |
| ----------------- | ---------------------------------: | --------------------------: | ----------------------: |
| Air → glass       |                               0.96 |                   0.426666… |                   8.192 |
| Glass → air       |                               0.96 |                        2.16 |                  41.472 |

Those four numeric assertions first failed at the tabulated values. After
implementation they pass normally: transmitted power fraction **0.96** and
splat **18.432** in both directions. Camera radiance, oblique-incidence, and
matched-index checks also pass.

The permanent `materials/mirror.ts` GPU parity manifest now exercises the
complete sample/evaluate contract on 252 cases: all three materials, both
operations, both interface sides, rejection, TIR, and equal indices. The
first device run exposed roundoff reflection at matched indices when u = 0.
Both twins now implement the exact equal-index case. The corrected grid
passes at the registered 1e-5 tolerance (maximum scaled error 1.20e-7).

Device verification on 2026-10-03: Apple Metal 3, headless Chrome 154. All
four engines compiled and ran without GPU validation errors. R0, R1, and R2
were each compared on eight Cornell glass paths (16×16, seed 42, depth 8;
first eight paths with transmission scanning samples, then y, then x).
There were no structural forks or throughput/contribution flags. The
comparator did flag near-zero rejected-light cosines (maximum relative
error 2.45e-4) and Fresnel values (9.04e-6). Repeating these cases with the
original committed camera kernels produced the same flagged maxima; these
are not a claim of exact CPU/GPU numerical identity.

A separate device fixture used the same emitter/interface/receiver ordering,
with 20×20 interface and receiver quads, a wide-view camera on the transmitted
side, 4×4 slots, seed 42, depth 2, and waves 0–7 at slot (0,0). Six entering
and one exiting transmitted paths were compared against the CPU reference:
no walk forks, connection anomalies, or flagged values. Packet power divided
by π A L_e was within 1.8e-7 of 1. This also exposed an existing light-trace
decoder bug: unwritten connection slots at specular vertices were decoded as
real connections. The decoder now omits untouched slots while preserving
attempted-but-invalid connections; a unit test covers that distinction.

The suite now has 115 passing CPU tests; build/typecheck and lint pass.
Sampling axes and the stored path-record layout are unchanged. Explicit
coefficient division changes floating-point grouping, and corrected light
weights can change roulette decisions. Same-seed old images are not promised
bit-identical. No general BDPT connection or MIS claim follows from these
checks.

## 5. What role remains for “adjoint”?

A precise, useful statement is possible without making it the architecture.
Let S(a, db) be the physical power-scattering kernel: for a given incident
direction a, it distributes power over outgoing directions b. For incident
power measure ν and detector response h,

```latex
(\nu S)(B)=\int S(a,B)\,\nu(da),
\qquad
(Sh)(a)=\int h(b)\,S(a,db),
\qquad
\int h\,d(\nu S)=\int Sh\,d\nu.
```

For nonnegative quantities this is the kernel integration identity; for
signed quantities require the appropriate integrability. It expresses the
duality between transporting power forward and pulling a detector response
backward. It also accommodates atoms directly. The pushed measure acquires
a Jacobian when expressed as a radiance density; the kernel identity itself
does not require choosing a density.

Calling two density operators adjoints additionally requires specifying their
pairing and reference measures. It does not make an adjoint an inverse, and
it does not identify reverse-path sampling probabilities or supply the MIS
weights for bidirectional tracing. For this interface, Snell's law, power
conservation, and the quantity each estimator carries already determine the
required code. “Adjoint” can summarize a stated mathematical identity; it
cannot substitute for that derivation.

**Implemented boundary:** `BsdfContext.transport` is required;
`BsdfSample` separates continuous scattering density from sampling density,
and atomic scattering mass from sampling probability. `bsdfSampleWeight`
forms their ratio. CPU and GPU share this convention, and all GPU engines
use the material module's sampler and evaluator. General mixture composition
and measure brands remain separate work in design/10.
