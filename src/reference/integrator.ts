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

import { sampleQuadArea } from '../endpoints/quad-light';
import type { GeometryHit, Ray } from '../geometry/primitives';
import { intersect, quadArea } from '../geometry/primitives';
import type { Vec3 } from '../geometry/vec';
import { dot, length, negate, scale, sub } from '../geometry/vec';
import { ORIGIN_EPSILON, euclidean } from '../propagator/euclidean';
import type { SampleStream } from '../sampling';
import type { Spectral4 } from '../spectral';
import { evalSpectral4, maxSpectral4, mulSpectral4, scaleSpectral4, spectral4 } from '../spectral';
import type { Primitive, Scene } from './scene';

/** The slice's propagator. Milestone 2 threads this through as a parameter;
 * for now the reference binds the only occupant. */
const propagator = euclidean;

/** Russian roulette starts after this many bounces (a variance/cost choice,
 * not an invariant; Laine et al. start at 8, pbrt varies — 3 suits the small
 * bright box). Continuation probability is throughput-derived, clamped. */
const ROULETTE_START = 3;
const ROULETTE_CLAMP: readonly [number, number] = [0.05, 0.95];

/** MIS: the power heuristic with β = 2 (Veach 1997; the pbrt/Laine default). */
function powerHeuristic(pdfA: number, pdfB: number): number {
  return (pdfA * pdfA) / (pdfA * pdfA + pdfB * pdfB);
}

interface SceneHit extends GeometryHit {
  readonly primitive: Primitive;
}

export function intersectScene(scene: Scene, ray: Ray, tMin = ORIGIN_EPSILON): SceneHit | null {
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
    const hit = intersect(primitive.geometry, ray, ORIGIN_EPSILON);
    if (hit && hit.t < distance - ORIGIN_EPSILON) return true;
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

/**
 * Trace the path identified by (camera ray, stream, wavelengths): per-lane
 * radiance with all directional pdfs divided in. Pure in its arguments.
 */
export function tracePath(
  scene: Scene,
  cameraRay: Ray,
  stream: SampleStream,
  lambdas: readonly [number, number, number, number],
  maxDepth: number,
): Spectral4 {
  let radiance = spectral4(0);
  let throughput = spectral4(1);
  let ray = cameraRay;
  // The pinhole camera is a delta endpoint: the first emissive hit is
  // unweighted, exactly like a hit after a specular bounce.
  let prevWasDelta = true;
  let prevBsdfPdf = 0;
  let prevVertex = cameraRay.origin;

  for (let bounce = 0; bounce < maxDepth; bounce++) {
    const hit = intersectScene(scene, ray);
    if (hit === null) break; // open sky: no environment emission in the slice

    // --- Emissive hit: MIS against the light-sampling strategy that could
    // have produced this direction from the previous vertex.
    const wo = negate(ray.direction);
    const le = emitted(hit.primitive, hit.normal, wo, lambdas);
    if (maxSpectral4(le) > 0) {
      let weight = 1;
      if (!prevWasDelta) {
        // The light sampler's density for this direction: area pdf converted
        // to solid angle at the previous vertex, via the propagator's
        // measure-conversion Jacobian for the connecting segment.
        const geometry = hit.primitive.geometry;
        const area = geometry.kind === 'quad' ? quadArea(geometry) : 0;
        const [connection] = propagator.connect(prevVertex, hit.position);
        if (connection !== undefined) {
          const cosLight = dot(hit.normal, wo);
          const pdfLightSolidAngle = (1 / area) * connection.areaToSolidAngle(cosLight);
          weight = powerHeuristic(prevBsdfPdf, pdfLightSolidAngle);
        }
      }
      radiance = addSpectral(radiance, scaleSpectral4(mulSpectral4(throughput, le), weight));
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
      const evaluation = material.evaluate(wo, wi, hit.normal, lambdas);
      const cosLight = dot(lightSample.normal, negate(connection.arrivalDirection));
      if (evaluation !== null && cosLight > 0) {
        const shadowOrigin = propagator.offsetOrigin(hit.position, hit.normal);
        if (!occluded(scene, shadowOrigin, lightSample.point, lightPrimitive)) {
          const le2 = emitted(
            lightPrimitive,
            lightSample.normal,
            negate(connection.arrivalDirection),
            lambdas,
          );
          // Measure conversion, area → solid angle at the shading point.
          const pdfSolidAngle = lightSample.pdfArea * connection.areaToSolidAngle(cosLight);
          const weight = powerHeuristic(pdfSolidAngle, evaluation.pdf);
          const cosSurface = dot(wi, hit.normal);
          radiance = addSpectral(
            radiance,
            scaleSpectral4(
              mulSpectral4(mulSpectral4(throughput, evaluation.f), le2),
              (weight * cosSurface) / pdfSolidAngle,
            ),
          );
        }
      }
    }

    // --- Extend the path by BSDF sampling. Sidedness is the material's
    // decision (the dielectric accepts back-face arrivals); the lobe axis is
    // consumed for every material, used only by multi-lobe ones.
    const bsdfSample = material.sample(
      wo,
      hit.normal,
      lambdas,
      stream.bsdfLobe(bounce),
      stream.bsdfDirection(bounce),
    );
    if (bsdfSample === null) break;
    if (bsdfSample.kind === 'continuous') {
      const cosTheta = dot(bsdfSample.direction, hit.normal);
      throughput = mulSpectral4(
        throughput,
        scaleSpectral4(bsdfSample.f, cosTheta / bsdfSample.pdf),
      );
      prevWasDelta = false;
      prevBsdfPdf = bsdfSample.pdf;
    } else {
      throughput = mulSpectral4(throughput, bsdfSample.weight);
      prevWasDelta = true;
      prevBsdfPdf = 0;
    }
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
      if (stream.roulette(bounce) >= q) break;
      throughput = scaleSpectral4(throughput, 1 / q);
    }
  }

  return radiance;
}

function addSpectral(a: Spectral4, b: Spectral4): Spectral4 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]];
}
