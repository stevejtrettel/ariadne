// The reference light tracer: the pure t = 1 estimator of design/09 — light
// subpaths, every vertex connected to the camera, no NEE, no MIS. The second
// occupant of path construction, written in the same SampleStream /
// propagator / materials vocabulary as the integrator, and gated by the
// cornell-blocks equality check against it: two estimators of one integral
// (orthogonal to the twin bridge's two implementations of one estimator).
//
// Estimator (design/09's derivation, cross-checked against Mitsuba's
// perspective sensor): a vertex v with radiance-carrying throughput β splats
//
//     β · f_s(v; ω_in → ω_cam) · cosθ_v · V(v, camera)
//       · fl² / (A_film · d² · cos³θ)
//
// to the pixel its camera connection discovers. The film divides by the wave
// count alone (one wave = W·H paths = +1 spp everywhere): the A_film
// normalization applies the pixel average exactly once. Delta vertices
// cannot connect — `evaluate` returning null is the delta mark doing its
// job — so the mirror sphere and the view through the glass are
// expected-black, PT's caustic weakness mirrored.
//
// Transport-mode note (design/09, Boundaries): the dielectric's
// radiance-mode 1/η² rides along on light paths through the glass, but every
// connectable vertex sits outside the closed sphere, so the factor has
// telescoped to 1 by connection time. Reusing the materials unchanged is
// exact, not approximate.

import { PinholeCamera } from '../endpoints/camera';
import { sampleQuadArea } from '../endpoints/quad-light';
import type { Ray } from '../geometry/primitives';
import { intersect } from '../geometry/primitives';
import type { Vec3 } from '../geometry/vec';
import { add, dot, length, negate, orthonormalBasis, scale, sub } from '../geometry/vec';
import { euclidean } from '../propagator/euclidean';
import type { SampleStream } from '../sampling';
import type { Spectral4 } from '../spectral';
import { evalSpectral4, maxSpectral4, mulSpectral4, scaleSpectral4 } from '../spectral';
import { ROULETTE_CLAMP, ROULETTE_START, SHADOW_MARGIN, intersectScene } from './integrator';
import type { Scene } from './scene';

/** The slice's propagator — bound the same way the integrator binds it. */
const propagator = euclidean;

/** One camera connection's contribution: per-lane value with every
 * directional pdf divided in (the caller applies the wavelength-pdf
 * division and CIE conversion, exactly as in PT), addressed to the pixel
 * the connection discovered. */
export interface LightSplat {
  readonly pixelX: number;
  readonly pixelY: number;
  readonly value: Spectral4;
}

/** Is the segment from `from` (already offset) to the pinhole unblocked?
 * Unlike NEE's occlusion test there is no target primitive to ignore — the
 * pinhole is a point in free space — and self-escape at the source is the
 * origin offset's job (design/08). Same relative far margin as every shadow
 * ray. */
function visibleToCamera(scene: Scene, from: Vec3, cameraPosition: Vec3): boolean {
  const span = sub(cameraPosition, from);
  const distance = length(span);
  const ray: Ray = { origin: from, direction: scale(span, 1 / distance) };
  for (const primitive of scene.primitives) {
    const hit = intersect(primitive.geometry, ray, 0);
    if (hit && hit.t < distance * (1 - SHADOW_MARGIN)) return false;
  }
  return true;
}

/**
 * Trace the light path identified by (stream, wavelengths) and return its
 * camera splats. Pure in its arguments, like `tracePath`: the whole path is
 * a function of its SampleKey — the replay invariant carried over to slot
 * identity (design/09, decision 2).
 */
export function traceLightPath(
  scene: Scene,
  camera: PinholeCamera,
  stream: SampleStream,
  lambdas: readonly [number, number, number, number],
  maxDepth: number,
  width: number,
  height: number,
): LightSplat[] {
  const splats: LightSplat[] = [];
  const lightPrimitive = scene.primitives[scene.lightIndex]!;
  if (lightPrimitive.geometry.kind !== 'quad') throw new Error('the slice light must be a quad');
  if (!lightPrimitive.emission) throw new Error('the slice light must emit');
  const le = evalSpectral4(lightPrimitive.emission, lambdas);

  // --- Emission position: uniform by area (the endpoint block's first two
  // axes under their emission aliases; p_A in area measure).
  const emission = sampleQuadArea(lightPrimitive.geometry, stream.emissionPosition());

  // --- The emission vertex itself connects — the camera sees the emitter.
  // splat₀ = Le · cosθ_v · V · fl² / (A_film · d² · cos³θ · p_A), Le
  // one-sided: the front face only.
  const emissionConnection = camera.connect(emission.point, width, height);
  if (emissionConnection !== null) {
    const cosV = dot(emission.normal, emissionConnection.toCamera);
    if (cosV > 0) {
      const origin = propagator.offsetOrigin(emission.point, emission.normal);
      if (visibleToCamera(scene, origin, camera.position)) {
        const g =
          (cosV * emissionConnection.importance) /
          (emissionConnection.distance * emissionConnection.distance * emission.pdfArea);
        splats.push({
          pixelX: emissionConnection.pixelX,
          pixelY: emissionConnection.pixelY,
          value: scaleSpectral4(le, g),
        });
      }
    }
  }

  // --- Emission direction: cosine-weighted on the front hemisphere (the
  // polar map, as in Lambertian.sample), p_ω = cosθ₀/π. The initial
  // radiance-carrying throughput keeps the general bookkeeping
  // β₁ = Le · cosθ₀ / (p_A · p_ω) — π·A·Le in closed form for this light.
  const [u1, u2] = stream.emissionDirection();
  const r = Math.sqrt(u1);
  const phi = 2 * Math.PI * u2;
  const { t, b } = orthonormalBasis(emission.normal);
  const direction = add(
    add(scale(t, r * Math.cos(phi)), scale(b, r * Math.sin(phi))),
    scale(emission.normal, Math.sqrt(Math.max(0, 1 - u1))),
  );
  const cos0 = dot(direction, emission.normal);
  if (cos0 <= 0) return splats;
  const pdfDirection = cos0 / Math.PI;
  let throughput = scaleSpectral4(le, cos0 / (emission.pdfArea * pdfDirection));
  let ray: Ray = {
    origin: propagator.offsetOrigin(emission.point, emission.normal),
    direction,
  };

  for (let bounce = 0; bounce < maxDepth; bounce++) {
    const hit = intersectScene(scene, ray);
    if (hit === null) break; // open sky: the light path leaves the scene
    const wo = negate(ray.direction); // toward the previous vertex

    // --- Connect this vertex to the camera. `evaluate` is null for delta
    // materials (a specular vertex cannot connect) and for wrong-side
    // arrivals — the material owns its sidedness, as in NEE.
    const connection = camera.connect(hit.position, width, height);
    if (connection !== null) {
      const evaluation = hit.primitive.material.evaluate(
        wo,
        connection.toCamera,
        hit.normal,
        lambdas,
      );
      if (evaluation !== null) {
        const origin = propagator.offsetOrigin(hit.position, hit.normal);
        if (visibleToCamera(scene, origin, camera.position)) {
          const cosV = dot(connection.toCamera, hit.normal);
          const g = (cosV * connection.importance) / (connection.distance * connection.distance);
          splats.push({
            pixelX: connection.pixelX,
            pixelY: connection.pixelY,
            value: scaleSpectral4(mulSpectral4(throughput, evaluation.f), g),
          });
        }
      }
    }

    // --- Extend by BSDF sampling: the same throughput update, spawn
    // discipline, and roulette as the integrator — the estimator-shape
    // symmetry design/09 leans on. (The NEE slots idle; light paths sample
    // no lights.)
    const bsdfSample = hit.primitive.material.sample(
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
    } else {
      throughput = mulSpectral4(throughput, bsdfSample.weight);
    }
    // Spawn on the side the new direction leaves through, as in PT.
    const spawnNormal = dot(bsdfSample.direction, hit.normal) < 0 ? negate(hit.normal) : hit.normal;
    ray = {
      origin: propagator.offsetOrigin(hit.position, spawnNormal),
      direction: bsdfSample.direction,
    };

    // --- Russian roulette: same start bounce, same clamp, same axis.
    if (bounce >= ROULETTE_START) {
      const q = Math.min(Math.max(maxSpectral4(throughput), ROULETTE_CLAMP[0]), ROULETTE_CLAMP[1]);
      if (stream.roulette(bounce) >= q) return splats;
      throughput = scaleSpectral4(throughput, 1 / q);
    }
  }
  return splats;
}
