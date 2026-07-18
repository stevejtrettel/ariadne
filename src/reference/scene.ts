// Scene types and the two milestone-1 configurations (both built from the
// measured Cornell data in data/cornell-box/ — provenance in its README):
//
//   - the spectral Cornell box, primary/validation config — blocks swappable
//     for a diffuse and a mirror sphere per the milestone-1 scene plan;
//   - ball-on-plane under an open sky, the smoke-test config that exercises
//     the miss path the closed box (almost) never fires.
//
// Builders take file *contents* (strings), not paths, so Node and the browser
// load the same way.

import type { Spectrum } from '../spectral';
import { ConstantSpectrum, parseSpectraCsv } from '../spectral';
import type { PinholeCameraSpec } from '../endpoints/camera';
import type { Geometry, QuadGeometry } from '../geometry/primitives';
import type { Material } from '../materials/bsdf';
import { Dielectric, Lambertian, Mirror } from '../materials/bsdf';
import type { Vec3 } from '../geometry/vec';
import { vec3 } from '../geometry/vec';

export interface Primitive {
  readonly geometry: Geometry;
  readonly material: Material;
  /** Emitted radiance spectrum from the front face, if this is an emitter. */
  readonly emission?: Spectrum;
}

export interface Scene {
  readonly primitives: readonly Primitive[];
  /** The single area light of the slice: index into `primitives` (must be a
   * quad emitter). One light means light selection is deterministic; the
   * LightSelect axis stays addressed but unconsumed. */
  readonly lightIndex: number;
}

export interface CornellData {
  readonly geometryJson: string;
  readonly reflectanceCsv: string;
  readonly lightEmissionCsv: string;
  readonly cameraJson: string;
}

/** The light quad is coplanar with the ceiling in the measured data (the
 * source models the ceiling with a hole we do not cut). Lowering the light
 * this far breaks the tie robustly; it is a scene-assembly choice, not an
 * edit to the data. */
const LIGHT_DROP = 0.05;

/** Mirror reflectance: no measured Cornell datum exists (the real box has no
 * mirror); a flat 0.9 is the documented choice. */
const MIRROR_REFLECTANCE = 0.9;

interface CornellGeometryJson {
  [surface: string]: { material: string; quads: number[][][] };
}

function toVec3(v: number[]): Vec3 {
  return vec3(v[0]!, v[1]!, v[2]!);
}

function quad(vertices: number[][], drop = 0): QuadGeometry {
  const [a, b, c, d] = vertices as [number[], number[], number[], number[]];
  const lower = (v: number[]) => vec3(v[0]!, v[1]! - drop, v[2]!);
  return { kind: 'quad', vertices: [lower(a), lower(b), lower(c), lower(d)] };
}

export function buildCornellBox(
  data: CornellData,
  options: { spheres?: boolean; glass?: boolean } = {},
): { scene: Scene; camera: PinholeCameraSpec } {
  const spheres = options.spheres ?? true;
  const glass = options.glass ?? false;
  const geometry = JSON.parse(data.geometryJson) as CornellGeometryJson;
  const reflectance = parseSpectraCsv(data.reflectanceCsv);
  const lightSpd = parseSpectraCsv(data.lightEmissionCsv).get('emission')!;
  const cameraJson = JSON.parse(data.cameraJson) as {
    position: number[];
    direction: number[];
    up: number[];
    focal_length: number;
    film_width: number;
    film_height: number;
  };

  const materials = new Map<string, Material>([
    ['white', new Lambertian(reflectance.get('white')!)],
    ['green', new Lambertian(reflectance.get('green')!)],
    ['red', new Lambertian(reflectance.get('red')!)],
    // The source: the light surface itself reflects with a flat 0.78.
    ['light', new Lambertian(new ConstantSpectrum(0.78))],
  ]);

  const primitives: Primitive[] = [];
  let lightIndex = -1;
  for (const [name, surface] of Object.entries(geometry)) {
    if (spheres && (name === 'short_block' || name === 'tall_block')) continue;
    const material = materials.get(surface.material)!;
    for (const vertices of surface.quads) {
      if (name === 'light') {
        lightIndex = primitives.length;
        primitives.push({
          geometry: quad(vertices, LIGHT_DROP),
          material,
          emission: lightSpd,
        });
      } else {
        primitives.push({ geometry: quad(vertices), material });
      }
    }
  }

  if (spheres) {
    // Spheres sit where the blocks' top-face centroids were, resting on the
    // floor: the diffuse sphere at the short block, the mirror at the tall.
    primitives.push({
      geometry: { kind: 'sphere', center: vec3(185.5, 82.5, 169), radius: 82.5 },
      // The glass option swaps the diffuse sphere for the dielectric, keeping
      // the mirror: all three materials in frame. η = 1.5 (crown-glass-ish),
      // clear (constant tint 1).
      material: glass ? new Dielectric(1.5, new ConstantSpectrum(1)) : materials.get('white')!,
    });
    primitives.push({
      geometry: { kind: 'sphere', center: vec3(368.5, 110, 351.25), radius: 110 },
      material: new Mirror(new ConstantSpectrum(MIRROR_REFLECTANCE)),
    });
  }

  return {
    scene: { primitives, lightIndex },
    camera: {
      position: toVec3(cameraJson.position),
      direction: toVec3(cameraJson.direction),
      up: toVec3(cameraJson.up),
      focalLength: cameraJson.focal_length,
      filmWidth: cameraJson.film_width,
      filmHeight: cameraJson.film_height,
    },
  };
}

/** The smoke-test config: a red ball on a white plane under a small light and
 * an open black sky. Reuses the measured Cornell spectra. */
export function buildBallOnPlane(data: {
  readonly reflectanceCsv: string;
  readonly lightEmissionCsv: string;
}): { scene: Scene; camera: PinholeCameraSpec } {
  const reflectance = parseSpectraCsv(data.reflectanceCsv);
  const lightSpd = parseSpectraCsv(data.lightEmissionCsv).get('emission')!;

  const primitives: Primitive[] = [
    {
      // Floor: 600×600 quad at y = 0, front face up.
      geometry: quad([
        [300, 0, -300],
        [-300, 0, -300],
        [-300, 0, 300],
        [300, 0, 300],
      ]),
      material: new Lambertian(reflectance.get('white')!),
    },
    {
      geometry: { kind: 'sphere', center: vec3(0, 80, 0), radius: 80 },
      material: new Lambertian(reflectance.get('red')!),
    },
    {
      // Light: 120×120 overhead at y = 380, front face down (winding as the
      // Cornell light's: counter-clockwise seen from below).
      geometry: quad([
        [60, 380, -60],
        [60, 380, 60],
        [-60, 380, 60],
        [-60, 380, -60],
      ]),
      material: new Lambertian(new ConstantSpectrum(0.78)),
      emission: lightSpd,
    },
  ];

  return {
    scene: { primitives, lightIndex: 2 },
    camera: {
      position: vec3(0, 160, -420),
      direction: vec3(0, -0.19, 0.98),
      up: vec3(0, 1, 0),
      focalLength: 0.035,
      filmWidth: 0.025,
      filmHeight: 0.025,
    },
  };
}
