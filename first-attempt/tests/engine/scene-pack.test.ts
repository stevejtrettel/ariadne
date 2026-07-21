// The scene pack's layout contract, verified by unpacking: every primitive's
// header and geometry round-trips, spectra deduplicate by identity, and the
// packed tables reproduce the source spectra at their knots.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MATERIAL_LAMBERTIAN,
  MATERIAL_MIRROR,
  PRIM_KIND_QUAD,
  PRIM_KIND_SPHERE,
  PRIM_STRIDE,
  packScene,
} from '../../src/engine/scene-pack';
import { buildCornellBox } from '../../src/reference';
import { parseCieCsv } from '../../src/spectral';

const data = {
  geometryJson: readFileSync('data/cornell-box/geometry.json', 'utf8'),
  reflectanceCsv: readFileSync('data/cornell-box/reflectance.csv', 'utf8'),
  lightEmissionCsv: readFileSync('data/cornell-box/light-emission.csv', 'utf8'),
  cameraJson: readFileSync('data/cornell-box/camera.json', 'utf8'),
};
const observer = parseCieCsv(readFileSync('data/cie/CIE_xyz_1931_2deg.csv', 'utf8'));

describe('engine/scene-pack', () => {
  const { scene } = buildCornellBox(data);
  const packed = packScene(scene, observer);

  it('packs every primitive with the right kind and stride', () => {
    expect(packed.primitiveCount).toBe(8);
    expect(packed.primitives).toHaveLength(8 * PRIM_STRIDE * 4);
    const kinds = Array.from({ length: 8 }, (_, i) => packed.primitives[i * PRIM_STRIDE * 4]);
    expect(kinds.filter((k) => k === PRIM_KIND_QUAD)).toHaveLength(6);
    expect(kinds.filter((k) => k === PRIM_KIND_SPHERE)).toHaveLength(2);
    expect(packed.lightIndex).toBe(scene.lightIndex);
  });

  it('round-trips geometry: the light quad and the mirror sphere', () => {
    const lightBase = packed.lightIndex * PRIM_STRIDE * 4;
    // Light: quad, lambertian, has emission, first vertex y dropped to 548.75.
    expect(packed.primitives[lightBase]).toBe(PRIM_KIND_QUAD);
    expect(packed.primitives[lightBase + 1]).toBe(MATERIAL_LAMBERTIAN);
    expect(packed.primitives[lightBase + 5]).toBeGreaterThan(0); // emissionCount
    expect(packed.primitives[lightBase + 9]).toBeCloseTo(548.75, 4);

    // The mirror sphere: last primitive, radius 110 at the tall block's spot.
    const sphereBase = 7 * PRIM_STRIDE * 4;
    expect(packed.primitives[sphereBase]).toBe(PRIM_KIND_SPHERE);
    expect(packed.primitives[sphereBase + 1]).toBe(MATERIAL_MIRROR);
    expect(packed.primitives[sphereBase + 5]).toBe(0); // no emission
    expect(packed.primitives[sphereBase + 11]).toBeCloseTo(110, 4);
  });

  it('deduplicates shared spectra and honors the table layout', () => {
    // Distinct spectra: white (walls + diffuse sphere share), green, red,
    // light-surface constant 0.78, light SPD, mirror constant 0.9.
    // white/green/red = 76-point tables, SPD = 4, constants = 2 each.
    expect(packed.spectrumData).toHaveLength(2 * (76 * 3 + 4 + 2 + 2));
    // The white table's first knot: wavelength 400, value 0.343.
    const whiteBase = packed.primitives[2]!; // albedoOffset of primitive 0 (white floor)
    const whiteCount = packed.primitives[3]!;
    expect(whiteCount).toBe(76);
    expect(packed.spectrumData[whiteBase]).toBeCloseTo(400, 5);
    expect(packed.spectrumData[whiteBase + 76]).toBeCloseTo(0.343, 6);
  });

  it('packs the CIE table interleaved at 1 nm', () => {
    expect(packed.cieData).toHaveLength(471 * 3);
    const [x555] = observer.at(555);
    expect(packed.cieData[(555 - 360) * 3]).toBeCloseTo(x555, 6);
  });
});
