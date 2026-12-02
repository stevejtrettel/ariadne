// The census scenes built on the measured Cornell data (design/12 §5 — the
// measurements are data and are copied; this code is written for our
// architecture, never quarried; doc 03 §4 as amended). The caller supplies
// file CONTENTS, not paths, so the same constructors serve Node tests and the
// browser (the parseSpectraCsv pattern).
//
// What the data says (data/cornell-box/README.md): geometry.json lists every
// surface as named quad groups with material labels, vertices verbatim from
// the measured box (deliberately not perpendicular — do not "fix" them);
// reflectance.csv carries the measured white/green/red curves; the light has
// constant reflectance 0.78 (stated by the source) and the measured emission
// curve. Ids follow the data file's own order — the order IS the data's,
// which is what makes it stable (design/12 §0).
//
// AUTHORED CHOICES (ours, not measurements — carried forward verbatim from
// the milestone-1 scene plan so Stage 3's per-path transcript cross-check
// compares the same scenes; provenance: first-attempt/src/reference/scene.ts,
// values only, code written fresh):
//   - LIGHT_DROP: the measured lamp is exactly coplanar with the ceiling
//     (y = 548.8, pinned by a witness); lowering the lamp 0.05 breaks the tie
//     robustly — a scene-ASSEMBLY choice, not an edit to the data.
//   - the sphere variants: the two blocks swap for spheres resting on the
//     floor where the blocks' top-face centroids were — diffuse (white) at
//     the short block, mirror (flat 0.9 — no measured mirror datum exists) at
//     the tall; the glass variant swaps the diffuse sphere for clear η = 1.5
//     dielectric so all three materials are in frame.

import { quad, quadPositions, sphere } from '../geometry';
import { dielectric, diffuse, mirror } from '../materials';
import { areaLight } from '../endpoints';
import { ConstantSpectrum, parseSpectraCsv } from '../spectral';
import type { Point, Propagator } from '../propagator';
import { buildScene } from './scene';
import type { BuiltScene, Primitive, SceneEmitter } from './scene';

/** geometry.json: named groups of quads, each group wearing one material. */
interface GeometryFile {
  readonly [group: string]: {
    readonly material: string;
    readonly quads: readonly (readonly (readonly [number, number, number])[])[];
  };
}

/** Which Cornell configuration to assemble — stated explicitly, never
 * defaulted (design/12 §0: compiled output has no defaults):
 * 'blocks' — the classic measured box, all quads;
 * 'spheres' — blocks swapped for a diffuse and a mirror sphere (the
 *             milestone-1 primary configuration, per the data README);
 * 'glass'  — as 'spheres' with the diffuse sphere made clear dielectric. */
export type CornellVariant = 'blocks' | 'spheres' | 'glass';

export interface CornellBox extends BuiltScene {
  /** Provenance, beside the scene and never inside it (doc 03 §3): the data
   * file's group name for each primitive, e.g. "light", "tallBlock[2]". */
  readonly primitiveNames: readonly string[];
}

/** The lamp's assembly drop (authored choice — see the header comment). */
export const LIGHT_DROP = 0.05;

/** The material symbol table, in documented fixed order. The variant spheres
 * append to it (mirror = 4, dielectric = 5) without renumbering the base. */
const MATERIAL_IDS: Readonly<Record<string, number>> = {
  white: 0,
  green: 1,
  red: 2,
  light: 3,
};
const MIRROR_MATERIAL_ID = 4;
const DIELECTRIC_MATERIAL_ID = 5;

/** Mirror reflectance: no measured Cornell datum exists (the real box has no
 * mirror); a flat 0.9 is the documented authored choice. */
const MIRROR_REFLECTANCE = 0.9;

export function cornellBox(
  files: { geometryJson: string; reflectanceCsv: string; emissionCsv: string },
  propagator: Propagator,
  variant: CornellVariant,
): CornellBox {
  const geometry = JSON.parse(files.geometryJson) as GeometryFile;
  const reflectance = parseSpectraCsv(files.reflectanceCsv);
  const emission = parseSpectraCsv(files.emissionCsv).get('emission');
  if (!emission) throw new Error('cornell: emission.csv has no "emission" column');
  const spectrum = (name: string) => {
    const s = reflectance.get(name);
    if (!s) throw new Error(`cornell: reflectance.csv has no "${name}" column`);
    return s;
  };

  // Materials, in the MATERIAL_IDS order. The light surface both emits (the
  // emitter below) and reflects (constant 0.78, per the source). The variant
  // materials are appended so every variant shares the base numbering.
  const white = spectrum('white');
  const materials = [
    diffuse(white),
    diffuse(spectrum('green')),
    diffuse(spectrum('red')),
    diffuse(new ConstantSpectrum(0.78)),
    mirror(new ConstantSpectrum(MIRROR_REFLECTANCE)),
    dielectric(1.5, new ConstantSpectrum(1)),
  ];

  // Primitives: every quad of every group, ids in the data file's own order
  // (sphere variants: the blocks are omitted and the spheres appended, so the
  // surviving quads keep their relative order). The light group's single quad
  // is remembered so the emitter's carrier declaration and its position
  // measure are built FROM THE SAME (dropped) VERTICES at this one site
  // (design/12 §2, corners written once).
  const primitives: Primitive[] = [];
  const primitiveNames: string[] = [];
  let lightCarrier: number | null = null;
  let lightCorners: readonly Point[] | null = null;
  for (const [group, { material, quads }] of Object.entries(geometry)) {
    if (variant !== 'blocks' && (group === 'short_block' || group === 'tall_block')) continue;
    const materialId = MATERIAL_IDS[material];
    if (materialId === undefined) {
      throw new Error(`cornell: geometry group "${group}" names unknown material "${material}"`);
    }
    const drop = group === 'light' ? LIGHT_DROP : 0;
    quads.forEach((corners, i) => {
      const [a, b, c, d] = corners.map(([x, y, z]) => ({ x, y: y - drop, z }) as Point) as [
        Point,
        Point,
        Point,
        Point,
      ];
      const id = primitives.length;
      primitives.push({ id, shape: quad(a, b, c, d), materialId });
      primitiveNames.push(quads.length === 1 ? group : `${group}[${i}]`);
      if (group === 'light') {
        if (lightCarrier !== null) throw new Error('cornell: the light group must be one quad');
        lightCarrier = id;
        lightCorners = [a, b, c, d];
      }
    });
  }
  if (lightCarrier === null || lightCorners === null) {
    throw new Error('cornell: geometry.json has no "light" group');
  }
  const [a, b, c, d] = lightCorners as [Point, Point, Point, Point];

  if (variant !== 'blocks') {
    primitives.push({
      id: primitives.length,
      shape: sphere({ x: 185.5, y: 82.5, z: 169 }, 82.5),
      materialId: variant === 'glass' ? DIELECTRIC_MATERIAL_ID : MATERIAL_IDS['white']!,
    });
    primitiveNames.push(variant === 'glass' ? 'glass_sphere' : 'diffuse_sphere');
    primitives.push({
      id: primitives.length,
      shape: sphere({ x: 368.5, y: 110, z: 351.25 }, 110),
      materialId: MIRROR_MATERIAL_ID,
    });
    primitiveNames.push('mirror_sphere');
  }

  const emitters: SceneEmitter[] = [
    { id: 0, emitter: areaLight(quadPositions(a, b, c, d), emission), carrier: lightCarrier },
  ];

  const built = buildScene({ propagator, primitives, materials, emitters });
  return { ...built, primitiveNames };
}

/** The smoke-test scene: a red ball on a white plane under a small overhead
 * light and an open black sky — the configuration that exercises the miss
 * path the closed box (almost) never fires. Geometry and pose are authored
 * choices (same provenance discipline as the header); the spectra are the
 * measured Cornell curves. */
export function ballOnPlane(
  files: { reflectanceCsv: string; emissionCsv: string },
  propagator: Propagator,
): CornellBox {
  const reflectance = parseSpectraCsv(files.reflectanceCsv);
  const emission = parseSpectraCsv(files.emissionCsv).get('emission');
  if (!emission) throw new Error('ball-on-plane: emission.csv has no "emission" column');
  const spectrum = (name: string) => {
    const s = reflectance.get(name);
    if (!s) throw new Error(`ball-on-plane: reflectance.csv has no "${name}" column`);
    return s;
  };

  const materials = [
    diffuse(spectrum('white')),
    diffuse(spectrum('red')),
    diffuse(new ConstantSpectrum(0.78)),
  ];

  // Floor: 600×600 at y = 0, front face up. Light: 120×120 overhead at
  // y = 380, wound front-face DOWN like the Cornell lamp.
  const floor: [Point, Point, Point, Point] = [
    { x: 300, y: 0, z: -300 },
    { x: -300, y: 0, z: -300 },
    { x: -300, y: 0, z: 300 },
    { x: 300, y: 0, z: 300 },
  ];
  const lamp: [Point, Point, Point, Point] = [
    { x: 60, y: 380, z: -60 },
    { x: 60, y: 380, z: 60 },
    { x: -60, y: 380, z: 60 },
    { x: -60, y: 380, z: -60 },
  ];

  const primitives: Primitive[] = [
    { id: 0, shape: quad(...floor), materialId: 0 },
    { id: 1, shape: sphere({ x: 0, y: 80, z: 0 }, 80), materialId: 1 },
    { id: 2, shape: quad(...lamp), materialId: 2 },
  ];
  const emitters: SceneEmitter[] = [
    { id: 0, emitter: areaLight(quadPositions(...lamp), emission), carrier: 2 },
  ];

  const built = buildScene({ propagator, primitives, materials, emitters });
  return { ...built, primitiveNames: ['floor', 'ball', 'light'] };
}
