// Scene assembly and end-to-end render sanity: camera orientation against the
// published Cornell photographs, determinism of the whole render (the replay
// invariant at image scale), and finite non-black smoke renders of both
// milestone-1 configurations.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PinholeCamera } from '../../src/endpoints';
import { parseCieCsv } from '../../src/spectral';
import {
  buildBallOnPlane,
  buildCornellBox,
  intersectScene,
  renderScene,
} from '../../src/reference';

const data = {
  geometryJson: readFileSync('data/cornell-box/geometry.json', 'utf8'),
  reflectanceCsv: readFileSync('data/cornell-box/reflectance.csv', 'utf8'),
  lightEmissionCsv: readFileSync('data/cornell-box/light-emission.csv', 'utf8'),
  cameraJson: readFileSync('data/cornell-box/camera.json', 'utf8'),
};
const observer = parseCieCsv(readFileSync('data/cie/CIE_xyz_1931_2deg.csv', 'utf8'));

describe('reference/scene', () => {
  it('assembles the Cornell box: 6 quads + 2 spheres, light identified', () => {
    const { scene } = buildCornellBox(data);
    expect(scene.primitives).toHaveLength(8);
    const light = scene.primitives[scene.lightIndex]!;
    expect(light.emission).toBeDefined();
    // The light sits just below the coplanar ceiling (the documented drop).
    expect(light.geometry.kind).toBe('quad');
    if (light.geometry.kind === 'quad') {
      expect(light.geometry.vertices[0]!.y).toBeCloseTo(548.75, 10);
    }
  });

  it('orients the camera like the photographs: red wall left, green right', () => {
    const { scene, camera: spec } = buildCornellBox(data);
    const camera = new PinholeCamera(spec);
    const width = 100;
    const height = 100;
    // Center ray: straight through the box to the back wall.
    const center = intersectScene(scene, camera.generateRay(50, 50, width, height, [0.5, 0.5]))!;
    expect(center.position.z).toBeCloseTo(559.2, 0);
    // Toward the left of the image: larger world x (the red wall side,
    // x ≈ 553). Extreme edge rays are excluded on purpose — the published
    // camera frames slightly wider than the box's open front, so they can
    // legitimately miss everything.
    const left = intersectScene(scene, camera.generateRay(10, 50, width, height, [0.5, 0.5]))!;
    const right = intersectScene(scene, camera.generateRay(89, 50, width, height, [0.5, 0.5]))!;
    expect(left.position.x).toBeGreaterThan(right.position.x);
  });

  it('renders deterministically (image-scale replay)', () => {
    const { scene, camera } = buildCornellBox(data);
    const options = { width: 6, height: 6, samplesPerPixel: 2, maxDepth: 4, seed: 42 };
    const a = renderScene(scene, camera, observer, options);
    const b = renderScene(scene, camera, observer, options);
    for (let py = 0; py < 6; py++) {
      for (let px = 0; px < 6; px++) {
        expect(a.pixelXyz(px, py)).toEqual(b.pixelXyz(px, py));
      }
    }
  });

  it('smoke-renders both configurations finite and non-black', () => {
    const cornell = buildCornellBox(data);
    const ball = buildBallOnPlane(data);
    for (const { scene, camera } of [cornell, ball]) {
      const film = renderScene(scene, camera, observer, {
        width: 8,
        height: 8,
        samplesPerPixel: 4,
        maxDepth: 5,
        seed: 7,
      });
      let total = 0;
      for (let py = 0; py < 8; py++) {
        for (let px = 0; px < 8; px++) {
          const [x, y, z] = film.pixelXyz(px, py);
          expect(Number.isFinite(x + y + z)).toBe(true);
          expect(y).toBeGreaterThanOrEqual(0);
          total += y;
        }
      }
      expect(total).toBeGreaterThan(0);
    }
  });
});
