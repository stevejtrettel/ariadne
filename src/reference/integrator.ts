// The reference integrator: unidirectional spectral path tracing with next
// event estimation and multiple importance sampling, written as the
// executable definition of the milestone-1 math (docs/design/00: recursive-
// or-loop scalar f64, no queues, readability first). Every stochastic
// decision comes from the SampleStream by name; the whole path is a pure
// function of its SampleKey — the replay invariant, exercised.
//
// Estimator shape (design/04, Wilkie et al. 2014 eq. 11 specialized to
// wavelength-independent path sampling): per-lane radiance estimates carry
// all directional pdf divisions; the caller divides by the wavelength-pdf sum
// Σₖ p(λᵏ) — computed through the distribution seam — when converting to
// color. Throughput and pdfs stay separate throughout (the standing
// invariant); delta events are categorical, never given densities.

import type { SampleStream } from '../sampling';
import type { Spectral4 } from '../spectral';
import { evalSpectral4, maxSpectral4, mulSpectral4, scaleSpectral4, spectral4 } from '../spectral';
import type { GeometryHit, Ray } from './geometry';
import { ORIGIN_EPSILON, intersect, quadArea } from './geometry';
import type { Primitive, Scene } from './scene';
import type { Vec3 } from './vec';
import { add, dot, length, negate, normalize, scale, sub } from './vec';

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

/** Uniform-by-area sample of the scene's quad light. Density reported in
 * area measure — the conversion to solid angle (a measure conversion, with
 * its distance²/cosθ Jacobian) happens at the call site that needs it. */
function sampleLight(
  scene: Scene,
  u: readonly [number, number],
): { point: Vec3; normal: Vec3; pdfArea: number; primitive: Primitive } {
  const primitive = scene.primitives[scene.lightIndex]!;
  const geometry = primitive.geometry;
  if (geometry.kind !== 'quad') throw new Error('the slice light must be a quad');
  const [v0, v1, v2, v3] = geometry.vertices;
  // Uniform over the quad: pick a triangle by area, then a uniform point via
  // the √ barycentric map.
  const e1 = sub(v1, v0);
  const e2 = sub(v2, v0);
  const e3 = sub(v3, v0);
  const area1 = 0.5 * length(crossOf(e1, e2));
  const area2 = 0.5 * length(crossOf(e2, e3));
  const total = area1 + area2;
  let u1 = u[0];
  const u2 = u[1];
  let a: Vec3, b: Vec3, c: Vec3;
  if (u1 * total < area1) {
    u1 = (u1 * total) / area1;
    [a, b, c] = [v0, v1, v2];
  } else {
    u1 = (u1 * total - area1) / area2;
    [a, b, c] = [v0, v2, v3];
  }
  const su = Math.sqrt(u1);
  const point = add(add(scale(a, 1 - su), scale(b, su * (1 - u2))), scale(c, su * u2));
  const normal = normalize(crossOf(sub(b, a), sub(c, a)));
  return { point, normal, pdfArea: 1 / total, primitive };
}

function crossOf(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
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
        // to solid angle at the previous vertex (Jacobian dist²/cosθ_light).
        const geometry = hit.primitive.geometry;
        const area = geometry.kind === 'quad' ? quadArea(geometry) : 0;
        const distance = length(sub(hit.position, prevVertex));
        const cosLight = dot(hit.normal, wo);
        const pdfLightSolidAngle = (1 / area) * ((distance * distance) / cosLight);
        weight = powerHeuristic(prevBsdfPdf, pdfLightSolidAngle);
      }
      radiance = addSpectral(radiance, scaleSpectral4(mulSpectral4(throughput, le), weight));
    }

    const material = hit.primitive.material;

    // --- Next event estimation (only meaningful for continuous materials;
    // `evaluate` returning null is the delta mark doing its job).
    const lightSample = sampleLight(scene, stream.lightPoint(bounce));
    const toLight = sub(lightSample.point, hit.position);
    const distance = length(toLight);
    const wi = scale(toLight, 1 / distance);
    const evaluation = material.evaluate(wo, wi, hit.normal, lambdas);
    const cosLight = dot(lightSample.normal, negate(wi));
    if (evaluation !== null && cosLight > 0) {
      const shadowOrigin = add(hit.position, scale(hit.normal, ORIGIN_EPSILON));
      if (!occluded(scene, shadowOrigin, lightSample.point, lightSample.primitive)) {
        const le2 = emitted(lightSample.primitive, lightSample.normal, negate(wi), lambdas);
        // Measure conversion, area → solid angle at the shading point.
        const pdfSolidAngle = lightSample.pdfArea * ((distance * distance) / cosLight);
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

    // --- Extend the path by BSDF sampling.
    const bsdfSample = material.sample(wo, hit.normal, lambdas, stream.bsdfDirection(bounce));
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
    ray = {
      origin: add(hit.position, scale(hit.normal, ORIGIN_EPSILON)),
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
