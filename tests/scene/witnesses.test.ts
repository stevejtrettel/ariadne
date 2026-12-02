// Hand-derived witnesses for the scene module (design/12 §8): the coherence
// validator over tampered values, the identity witness (aggregate primId =
// declared id), the coupling witness (the sampled light and the occluding
// surface are the same object), and the census Cornell box checked against the
// cited measurements in data/ — independent of the first attempt.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { ballOnPlane, buildScene, cornellBox, LIGHT_DROP, validateScene } from '../../src/scene';
import type { Scene, SceneInput } from '../../src/scene';
import { quad, quadPositions } from '../../src/geometry';
import type { LocalDir } from '../../src/geometry';
import { areaLight, pointLight } from '../../src/endpoints';
import { diffuse } from '../../src/materials';
import { euclidean } from '../../src/propagator';
import type { Point, Tangent } from '../../src/propagator';
import { ConstantSpectrum } from '../../src/spectral';
import type { SpectralSample } from '../../src/spectral';

const λ: SpectralSample = [400, 500, 600, 700];

// A tiny two-quad world: q0 in the z = 0 plane, q1 in the z = 5 plane (both
// wound with outward normal +z), an area light on q1, a carrier-less point
// light. Every declaration hand-written, every consequence hand-derivable.
function tinyInput(): SceneInput {
  const c0: [Point, Point, Point, Point] = [
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
    { x: 1, y: 1, z: 0 },
    { x: 0, y: 1, z: 0 },
  ];
  const c1: [Point, Point, Point, Point] = [
    { x: 0, y: 0, z: 5 },
    { x: 1, y: 0, z: 5 },
    { x: 1, y: 1, z: 5 },
    { x: 0, y: 1, z: 5 },
  ];
  return {
    propagator: euclidean,
    primitives: [
      { id: 0, shape: quad(...c0), materialId: 0 },
      { id: 1, shape: quad(...c1), materialId: 0 },
    ],
    materials: [diffuse(new ConstantSpectrum(0.5))],
    emitters: [
      { id: 0, emitter: areaLight(quadPositions(...c1), new ConstantSpectrum(3)), carrier: 1 },
      { id: 1, emitter: pointLight({ x: 5, y: 5, z: 5 }, new ConstantSpectrum(1)), carrier: null },
    ],
  };
}

describe('scene — the constructor lists both directions and validates them', () => {
  it('emitterOf is the carrier declarations, inverted; carrier-less emitters appear nowhere', () => {
    const { scene } = buildScene(tinyInput());
    expect(scene.emitterOf).toEqual([null, 0]);
  });

  it('rejects a tampered emitterOf (the redundancy is checked, not hoped)', () => {
    const { scene } = buildScene(tinyInput());
    const tampered: Scene = { ...scene, emitterOf: [0, null] };
    expect(() => validateScene(tampered)).toThrow(/emitterOf\[0\]/);
  });

  it('rejects ids out of position, missing carriers, missing materials, doubled carriers', () => {
    const good = tinyInput();
    const swap = {
      ...good,
      primitives: [
        { ...good.primitives[0]!, id: 1 },
        { ...good.primitives[1]!, id: 0 },
      ],
    };
    expect(() => buildScene(swap)).toThrow(/must equal its position/);

    const ghost = {
      ...good,
      emitters: [{ ...good.emitters[0]!, carrier: 5 }, good.emitters[1]!],
    };
    expect(() => buildScene(ghost)).toThrow(/does not exist/);

    const noMat = {
      ...good,
      primitives: [good.primitives[0]!, { ...good.primitives[1]!, materialId: 3 }],
    };
    expect(() => buildScene(noMat)).toThrow(/material 3/);

    const doubled = {
      ...good,
      emitters: [good.emitters[0]!, { ...good.emitters[1]!, carrier: 1 }],
    };
    expect(() => buildScene(doubled)).toThrow(/two emitters/);
  });
});

describe('scene — identity witness: the aggregate answers with the declared id', () => {
  const { aggregate } = buildScene(tinyInput());

  it('a ray aimed at each primitive returns that primitive’s id', () => {
    const atQ0: Tangent = { base: { x: 0.5, y: 0.4, z: -1 }, dir: { x: 0, y: 0, z: 1 } };
    expect(aggregate.intersect(atQ0, 1e-4, Infinity)!.primId).toBe(0);
    const atQ1: Tangent = { base: { x: 0.5, y: 0.4, z: 10 }, dir: { x: 0, y: 0, z: -1 } };
    expect(aggregate.intersect(atQ1, 1e-4, Infinity)!.primId).toBe(1);
  });
});

describe('scene — coupling witness: the sampled light IS the occluding surface', () => {
  it('a spot sampled from the light, shot at with a ray, lands on the declared carrier', () => {
    const { scene, aggregate } = buildScene(tinyInput());
    const light = scene.emitters[0]!;
    const spot = light.emitter.position().sample(0, [0.3, 0.7]).point;
    // Stand 3 units off the surface along its outward normal, aim back.
    const n = spot.normal!.dir;
    const from: Point = {
      x: spot.position.x + 3 * n.x,
      y: spot.position.y + 3 * n.y,
      z: spot.position.z + 3 * n.z,
    };
    const hit = aggregate.intersect(
      { base: from, dir: { x: -n.x, y: -n.y, z: -n.z } },
      1e-6,
      Infinity,
    )!;
    expect(hit.primId).toBe(light.carrier);
    expect(hit.position.x).toBeCloseTo(spot.position.x, 9);
    expect(hit.position.y).toBeCloseTo(spot.position.y, 9);
    expect(hit.position.z).toBeCloseTo(spot.position.z, 9);
    // And the T → E listing agrees: the hit resolves back to the emitter.
    expect(scene.emitterOf[hit.primId]).toBe(light.id);
  });
});

const cornellFiles = {
  geometryJson: readFileSync('data/cornell-box/geometry.json', 'utf8'),
  reflectanceCsv: readFileSync('data/cornell-box/reflectance.csv', 'utf8'),
  emissionCsv: readFileSync('data/cornell-box/light-emission.csv', 'utf8'),
};

describe('scene — the census Cornell box, checked against the cited measurements', () => {
  const box = cornellBox(cornellFiles, euclidean, 'blocks');
  const { scene } = box;
  const light = scene.emitters[0]!;

  it('lists the measured census: 16 primitives (6 surfaces + two 5-quad blocks), 1 emitter', () => {
    expect(scene.primitives).toHaveLength(16);
    // One material symbol table shared by every variant (ids never renumber);
    // the blocks configuration simply never references the last two entries.
    expect(scene.materials).toHaveLength(6);
    expect(scene.emitters).toHaveLength(1);
    expect(box.primitiveNames[light.carrier!]).toBe('light');
  });

  it('binds the light to its quad, both directions listed and agreeing', () => {
    expect(light.carrier).toBe(1); // the data file's order: floor, light, …
    expect(scene.emitterOf[1]).toBe(0);
    expect(scene.emitterOf.filter((e) => e !== null)).toHaveLength(1);
  });

  it('carries the measured spectra: white ρ(400 nm) = 0.343, emission(600 nm) = 15.6', () => {
    const up: LocalDir = { x: 0, y: 0, z: 1 };
    const white = scene.materials[0]!.evaluate(up, up, λ, 'from-camera')!;
    expect(white.f[0]).toBeCloseTo(0.343 / Math.PI, 12); // f = ρ/π, lane 0 = 400 nm
    const at = light.emitter.position().sample(0, [0.5, 0.5]).point;
    const front: Tangent = { base: at.position, dir: at.normal!.dir };
    expect(light.emitter.emitted(at, front, λ)[2]).toBeCloseTo(15.6, 12); // lane 2 = 600 nm
  });

  it('samples the light where the assembled scene puts it, facing down, with pdf 1/A', () => {
    // The measured lamp: x ∈ [213, 343], z ∈ [227, 332], area A = 130 × 105 =
    // 13650, wound so the outward normal is −y (into the box) — assembled
    // LIGHT_DROP below its measured y = 548.8 plane (the witness below).
    const s = light.emitter.position().sample(0, [0.4, 0.6]);
    const p = s.point.position;
    expect(p.y).toBeCloseTo(548.8 - LIGHT_DROP, 12);
    expect(p.x).toBeGreaterThanOrEqual(213);
    expect(p.x).toBeLessThanOrEqual(343);
    expect(p.z).toBeGreaterThanOrEqual(227);
    expect(p.z).toBeLessThanOrEqual(332);
    expect(s.pdf).toBeCloseTo(1 / 13650, 15);
    expect(s.point.normal!.dir.y).toBeCloseTo(-1, 12);
  });

  it('records the coplanarity fact and the assembly choice that resolves it', () => {
    // The published dataset has the full-top ceiling EXACTLY coplanar with the
    // lamp (both y = 548.8) — pinned from the raw data so nobody "discovers"
    // it as a bug later. The assembled scene lowers the lamp by LIGHT_DROP
    // (an authored assembly choice, not a data edit — carried forward from
    // the milestone-1 scene plan so Stage-3 transcripts compare like scenes).
    const raw = JSON.parse(cornellFiles.geometryJson) as {
      ceiling: { quads: number[][][] };
      light: { quads: number[][][] };
    };
    for (const v of raw.ceiling.quads[0]!) expect(v[1]).toBe(548.8);
    for (const v of raw.light.quads[0]!) expect(v[1]).toBe(548.8);

    // With the tie broken, the coupling witness is EXACT: a ray at a sampled
    // lamp spot hits the declared carrier, not the ceiling.
    const spot = light.emitter.position().sample(0, [0.5, 0.5]).point;
    const n = spot.normal!.dir;
    const from: Point = {
      x: spot.position.x + 100 * n.x,
      y: spot.position.y + 100 * n.y,
      z: spot.position.z + 100 * n.z,
    };
    const hit = box.aggregate.intersect(
      { base: from, dir: { x: -n.x, y: -n.y, z: -n.z } },
      1e-6,
      Infinity,
    )!;
    expect(hit.primId).toBe(light.carrier);
    expect(hit.position.y).toBeCloseTo(548.8 - LIGHT_DROP, 6);
    expect(scene.emitterOf[hit.primId]).toBe(light.id);
  });
});

describe('scene — the sphere variants and the smoke test', () => {
  it('cornell-spheres: blocks out, two spheres in, materials as authored', () => {
    const box = cornellBox(cornellFiles, euclidean, 'spheres');
    // 16 quads − 10 block quads + 2 spheres = 8 primitives.
    expect(box.scene.primitives).toHaveLength(8);
    expect(box.primitiveNames[6]).toBe('diffuse_sphere');
    expect(box.primitiveNames[7]).toBe('mirror_sphere');
    expect(box.scene.primitives[6]!.materialId).toBe(0); // white diffuse
    expect(box.scene.primitives[7]!.materialId).toBe(4); // mirror
    // The diffuse sphere sits where the short block stood: aim straight down.
    const hit = box.aggregate.intersect(
      { base: { x: 185.5, y: 500, z: 169 }, dir: { x: 0, y: -1, z: 0 } },
      1e-4,
      Infinity,
    )!;
    expect(hit.primId).toBe(6);
    expect(hit.position.y).toBeCloseTo(165, 9); // top of the r = 82.5 sphere
  });

  it('cornell-glass: the diffuse sphere becomes clear dielectric, mirror stays', () => {
    const box = cornellBox(cornellFiles, euclidean, 'glass');
    expect(box.scene.primitives).toHaveLength(8);
    expect(box.primitiveNames[6]).toBe('glass_sphere');
    expect(box.scene.primitives[6]!.materialId).toBe(5); // dielectric
    expect(box.scene.primitives[7]!.materialId).toBe(4); // mirror
  });

  it('ball-on-plane: three primitives, the lamp bound and facing down, an open sky', () => {
    const box = ballOnPlane(
      { reflectanceCsv: cornellFiles.reflectanceCsv, emissionCsv: cornellFiles.emissionCsv },
      euclidean,
    );
    expect(box.scene.primitives).toHaveLength(3);
    expect(box.primitiveNames).toEqual(['floor', 'ball', 'light']);
    expect(box.scene.emitterOf).toEqual([null, null, 0]);
    // The lamp faces down into the scene.
    const at = box.scene.emitters[0]!.emitter.position().sample(0, [0.5, 0.5]).point;
    expect(at.normal!.dir.y).toBeCloseTo(-1, 12);
    expect(at.position.y).toBeCloseTo(380, 12);
    // The open sky: a ray fired upward past the lamp escapes — the miss path
    // this scene exists to exercise.
    expect(
      box.aggregate.intersect(
        { base: { x: 200, y: 100, z: 200 }, dir: { x: 0, y: 1, z: 0 } },
        1e-4,
        Infinity,
      ),
    ).toBeNull();
  });
});
