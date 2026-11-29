// The reference integrator: unidirectional spectral path tracing with next
// event estimation and multiple importance sampling, written as the
// executable definition of the milestone-1 math (docs/design/00: recursive-
// or-loop scalar f64, no queues, readability first). Every stochastic
// decision comes from the SampleStream by name; the whole path is a pure
// function of its SampleKey — the replay invariant, exercised.
//
// Segment operations speak the propagator vocabulary (src/propagator/):
// connecting two vertices is `connect` (set-valued — Euclidean returns one),
// spawn origins come from `offsetOrigin`, and every area↔solid-angle
// conversion uses the propagator-supplied Jacobian. The Euclidean occupant
// makes these look like ceremony; milestone 2 is why they are not.
//
// Estimator shape (design/04, Wilkie et al. 2014 eq. 11 specialized to
// wavelength-independent path sampling): per-lane radiance estimates carry
// all directional pdf divisions; the caller divides by the wavelength-pdf sum
// Σₖ p(λᵏ) — computed through the distribution seam — when converting to
// color. Throughput and pdfs stay separate throughout (the standing
// invariant); delta events are categorical, never given densities.

import { bsdfSampleWeight } from '../materials';
import { sampleQuadArea } from '../endpoints/quad-light';
import type { GeometryHit, Ray } from '../geometry/primitives';
import { intersect, intersectTriangle, quadArea } from '../geometry/primitives';
import type { Vec3 } from '../geometry/vec';
import { dot, length, negate, scale, sub } from '../geometry/vec';
import { euclidean } from '../propagator/euclidean';
import type { SampleStream } from '../sampling';
import type { Spectral4 } from '../spectral';
import { evalSpectral4, maxSpectral4, mulSpectral4, scaleSpectral4, spectral4 } from '../spectral';
import type { PathObserver } from './transcript';
import type { Primitive, Scene } from './scene';

/** The slice's propagator. Milestone 2 threads this through as a parameter;
 * for now the reference binds the only occupant. */
const propagator = euclidean;

/** Russian roulette starts after this many bounces (a variance/cost choice,
 * not an invariant; Laine et al. start at 8, pbrt varies — 3 suits the small
 * bright box). Continuation probability is throughput-derived, clamped.
 * Exported: the light tracer runs the same roulette from the same start
 * bounce (design/09). */
export const ROULETTE_START = 3;
export const ROULETTE_CLAMP: readonly [number, number] = [0.05, 0.95];

/** MIS: the power heuristic with β = 2 (Veach 1997; the pbrt/Laine default). */
function powerHeuristic(pdfA: number, pdfB: number): number {
  return (pdfA * pdfA) / (pdfA * pdfA + pdfB * pdfB);
}

interface SceneHit extends GeometryHit {
  readonly primitive: Primitive;
}

/** Shadow-ray far margin, relative (design/08): occluders count only below
 * distance·(1 − SHADOW_MARGIN). Sandwiched between ulp-scale occluder-t
 * error (~28× below at scene scale) and the thinnest real gap, the 0.05
 * light drop (~12× above). WGSL twin in scene-common.wgsl. Exported: the
 * light tracer's camera-visibility rays use the same discipline. */
export const SHADOW_MARGIN = 1e-5;

/** t_min is 0 everywhere (design/08): self-escape is owned entirely by the
 * propagator's origin offset, not by a walk-side margin. */
export function intersectScene(scene: Scene, ray: Ray, tMin = 0): SceneHit | null {
  let closest: SceneHit | null = null;
  for (const primitive of scene.primitives) {
    const hit = intersect(primitive.geometry, ray, tMin);
    if (hit && (closest === null || hit.t < closest.t)) {
      closest = { ...hit, primitive };
    }
  }
  return closest;
}

/** Is the segment from `from` (already offset) to `to` blocked by anything
 * but `ignore`? Visibility is segment tracing — it joins the propagator
 * contract alongside tracing when the traversal question is taken up
 * (decision-space 5); until then it is Euclidean-inline traversal machinery. */
function occluded(scene: Scene, from: Vec3, to: Vec3, ignore: Primitive): boolean {
  const span = sub(to, from);
  const distance = length(span);
  const ray: Ray = { origin: from, direction: scale(span, 1 / distance) };
  for (const primitive of scene.primitives) {
    if (primitive === ignore) continue;
    const hit = intersect(primitive.geometry, ray, 0);
    if (hit && hit.t < distance * (1 - SHADOW_MARGIN)) return true;
  }
  return false;
}

/** Emitted radiance toward `toward` (front face only — one-sided emitter). */
function emitted(
  primitive: Primitive,
  normal: Vec3,
  toward: Vec3,
  lambdas: readonly [number, number, number, number],
): Spectral4 {
  if (!primitive.emission || dot(normal, toward) <= 0) return spectral4(0);
  return evalSpectral4(primitive.emission, lambdas);
}

/** The quad triangle bit, derived the way the GPU derives it (scene-common's
 * intersect_scene): re-test the first triangle; a miss means the hit landed
 * on the second. Observer-only — never on the rendering path. */
function hitSecondTriangle(hit: SceneHit, ray: Ray): boolean {
  const geometry = hit.primitive.geometry;
  if (geometry.kind !== 'quad') return false;
  const [v0, v1, v2] = geometry.vertices;
  return intersectTriangle(v0, v1, v2, ray, 0) === null;
}

/**
 * Trace the path identified by (camera ray, stream, wavelengths): per-lane
 * radiance with all directional pdfs divided in. Pure in its arguments.
 *
 * The optional observer receives every decision as it is made — the path
 * microscope's CPU transcript (design/07). Every hook argument is a value
 * this function computed anyway; with no observer the function is
 * arithmetically identical to its unobserved form (hash-gated).
 */
export function tracePath(
  scene: Scene,
  cameraRay: Ray,
  stream: SampleStream,
  lambdas: readonly [number, number, number, number],
  maxDepth: number,
  observer?: PathObserver,
): Spectral4 {
  let radiance = spectral4(0);
  let throughput = spectral4(1);
  let ray = cameraRay;
  // The pinhole camera is a delta endpoint: the first emissive hit is
  // unweighted, exactly like a hit after a specular bounce.
  let prevWasDelta = true;
  let prevBsdfPdf = 0;
  let prevVertex = cameraRay.origin;
  let pathEnded = false;

  for (let bounce = 0; bounce < maxDepth; bounce++) {
    observer?.bounceBegin?.(bounce);
    const hit = intersectScene(scene, ray);
    if (hit === null) {
      // open sky: no environment emission in the slice
      observer?.miss?.();
      observer?.terminal?.('miss');
      pathEnded = true;
      break;
    }
    if (observer?.hit) {
      observer.hit({
        prim: scene.primitives.indexOf(hit.primitive),
        t: hit.t,
        position: hit.position,
        normal: hit.normal,
        secondTriangle: hitSecondTriangle(hit, ray),
      });
    }

    // --- Emissive hit: MIS against the light-sampling strategy that could
    // have produced this direction from the previous vertex.
    const wo = negate(ray.direction);
    const context = { wo, normal: hit.normal, lambdas, transport: 'radiance' as const };
    const le = emitted(hit.primitive, hit.normal, wo, lambdas);
    if (maxSpectral4(le) > 0) {
      let weight = 1;
      let pdfLightSolidAngle: number | null = null;
      if (!prevWasDelta) {
        // The light sampler's density for this direction: area pdf converted
        // to solid angle at the previous vertex, via the propagator's
        // measure-conversion Jacobian for the connecting segment.
        const geometry = hit.primitive.geometry;
        const area = geometry.kind === 'quad' ? quadArea(geometry) : 0;
        const [connection] = propagator.connect(prevVertex, hit.position);
        if (connection !== undefined) {
          const cosLight = dot(hit.normal, wo);
          pdfLightSolidAngle = (1 / area) * connection.areaToSolidAngle(cosLight);
          weight = powerHeuristic(prevBsdfPdf, pdfLightSolidAngle);
        }
      }
      const contribution = scaleSpectral4(mulSpectral4(throughput, le), weight);
      radiance = addSpectral(radiance, contribution);
      observer?.emissive?.({ misWeight: weight, pdfLightSolidAngle, contribution });
    }

    const material = hit.primitive.material;

    // --- Next event estimation: sample the light in area measure, ask the
    // propagator for the connecting segment, convert measures, test
    // visibility. (Only meaningful for continuous materials; `evaluate`
    // returning null is the delta mark doing its job.)
    const lightPrimitive = scene.primitives[scene.lightIndex]!;
    if (lightPrimitive.geometry.kind !== 'quad') throw new Error('the slice light must be a quad');
    const lightSample = sampleQuadArea(lightPrimitive.geometry, stream.lightPoint(bounce));
    const [connection] = propagator.connect(hit.position, lightSample.point);
    if (connection !== undefined) {
      const wi = connection.direction;
      const evaluation = material.evaluate(context, wi);
      const cosLight = dot(lightSample.normal, negate(connection.arrivalDirection));
      if (evaluation !== null && cosLight > 0) {
        const shadowOrigin = propagator.offsetOrigin(hit.position, hit.normal);
        const blocked = occluded(scene, shadowOrigin, lightSample.point, lightPrimitive);
        if (!blocked) {
          const le2 = emitted(
            lightPrimitive,
            lightSample.normal,
            negate(connection.arrivalDirection),
            lambdas,
          );
          // Measure conversion, area → solid angle at the shading point.
          const pdfSolidAngle = lightSample.pdfArea * connection.areaToSolidAngle(cosLight);
          // At the depth cap no BSDF continuation can reach the emitter.
          // NEE is the sole active strategy for this connection.
          const weight = bounce + 1 < maxDepth ? powerHeuristic(pdfSolidAngle, evaluation.pdf) : 1;
          const contribution = scaleSpectral4(
            mulSpectral4(mulSpectral4(throughput, evaluation.scatteringDensity), le2),
            weight / pdfSolidAngle,
          );
          radiance = addSpectral(radiance, contribution);
          observer?.nee?.({
            lightPoint: lightSample.point,
            pdfArea: lightSample.pdfArea,
            cosLight,
            occluded: false,
            pdfSolidAngle,
            misWeight: weight,
            contribution,
          });
        } else {
          observer?.nee?.({
            lightPoint: lightSample.point,
            pdfArea: lightSample.pdfArea,
            cosLight,
            occluded: true,
            pdfSolidAngle: null,
            misWeight: null,
            contribution: null,
          });
        }
      } else if (evaluation !== null) {
        // Behind the light's front face: rejected before the visibility test.
        observer?.nee?.({
          lightPoint: lightSample.point,
          pdfArea: lightSample.pdfArea,
          cosLight,
          occluded: null,
          pdfSolidAngle: null,
          misWeight: null,
          contribution: null,
        });
      }
    }

    // --- Extend the path by BSDF sampling. Sidedness is the material's
    // decision (the dielectric accepts back-face arrivals); the lobe axis is
    // consumed for every material, used only by multi-lobe ones.
    const bsdfSample = material.sample(
      context,
      stream.bsdfLobe(bounce),
      stream.bsdfDirection(bounce),
    );
    if (bsdfSample === null) {
      observer?.event?.({ kind: 'absorbed' });
      observer?.terminal?.('absorbed');
      pathEnded = true;
      break;
    }
    throughput = mulSpectral4(throughput, bsdfSampleWeight(bsdfSample));
    if (bsdfSample.kind === 'continuous') {
      prevWasDelta = false;
      prevBsdfPdf = bsdfSample.pdf;
      observer?.event?.({
        kind: 'continuous',
        wi: bsdfSample.direction,
        pdfSolidAngle: bsdfSample.pdf,
      });
    } else {
      prevWasDelta = true;
      prevBsdfPdf = 0;
      observer?.event?.({
        kind: 'delta',
        wi: bsdfSample.direction,
        lobe: bsdfSample.lobe,
        uLobe: bsdfSample.uLobe,
        fresnelF: bsdfSample.fresnelF,
      });
    }
    observer?.throughputAfter?.(throughput);
    prevVertex = hit.position;
    // Spawn on the side the new direction leaves through (transmission exits
    // the back face); for reflection-side directions this is the geometric
    // normal unchanged, so pre-dielectric scenes are bit-identical.
    const spawnNormal = dot(bsdfSample.direction, hit.normal) < 0 ? negate(hit.normal) : hit.normal;
    ray = {
      origin: propagator.offsetOrigin(hit.position, spawnNormal),
      direction: bsdfSample.direction,
    };

    // --- Russian roulette (unbiased: survival compensated in throughput).
    if (bounce >= ROULETTE_START) {
      const q = Math.min(Math.max(maxSpectral4(throughput), ROULETTE_CLAMP[0]), ROULETTE_CLAMP[1]);
      const u = stream.roulette(bounce);
      if (u >= q) {
        observer?.roulette?.({ q, u, survived: false });
        observer?.terminal?.('roulette');
        pathEnded = true;
        break;
      }
      observer?.roulette?.({ q, u, survived: true });
      throughput = scaleSpectral4(throughput, 1 / q);
    }
  }

  if (!pathEnded) observer?.terminal?.('maxDepth');
  return radiance;
}

function addSpectral(a: Spectral4, b: Spectral4): Spectral4 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]];
}
