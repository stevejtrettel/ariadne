// The light tracer's gates (design/09, decision 5): the camera's connect is
// the exact inverse of generateRay; the film's wave accounting; the replay
// invariant at image scale; the expected black of delta-adjacent views; and
// the cornell-blocks equality gate — CPU LT and CPU PT are estimators of the
// same integral and must agree in the mean.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PinholeCamera } from '../../src/endpoints';
import { add, scale } from '../../src/geometry/vec';
import { parseCieCsv } from '../../src/spectral';
import { Film, buildCornellBox, renderLightScene, renderScene } from '../../src/reference';

const data = {
  geometryJson: readFileSync('data/cornell-box/geometry.json', 'utf8'),
  reflectanceCsv: readFileSync('data/cornell-box/reflectance.csv', 'utf8'),
  lightEmissionCsv: readFileSync('data/cornell-box/light-emission.csv', 'utf8'),
  cameraJson: readFileSync('data/cornell-box/camera.json', 'utf8'),
};
const observer = parseCieCsv(readFileSync('data/cie/CIE_xyz_1931_2deg.csv', 'utf8'));

function meanY(film: Film, width: number, height: number): number {
  let total = 0;
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      total += film.pixelXyz(px, py)[1];
    }
  }
  return total / (width * height);
}

describe('endpoints/camera connect (the film-point inverse map)', () => {
  const { camera: spec } = buildCornellBox(data);
  const camera = new PinholeCamera(spec);
  const width = 64;
  const height = 48;

  it('inverts generateRay: pixel recovered, importance is the derived constant', () => {
    const cases: readonly (readonly [number, number, number, number])[] = [
      [0, 0, 0.5, 0.5],
      [63, 47, 0.999, 0.001],
      [32, 24, 0.25, 0.75],
      [7, 40, 0.0, 0.0],
    ];
    for (const [px, py, jx, jy] of cases) {
      const ray = camera.generateRay(px, py, width, height, [jx, jy]);
      const point = add(ray.origin, scale(ray.direction, 123.7));
      const connection = camera.connect(point, width, height);
      expect(connection).not.toBeNull();
      expect(connection!.pixelX).toBe(px);
      expect(connection!.pixelY).toBe(py);
      expect(connection!.distance).toBeCloseTo(123.7, 9);
      // W_e · cos³θ · A_film = fl²: the importance carries no pixel-grid
      // factor (the A_film normalization of design/09).
      const aFilm = spec.filmWidth * spec.filmHeight;
      expect(connection!.importance * connection!.cosTheta ** 3 * aFilm).toBeCloseTo(
        spec.focalLength ** 2,
        12,
      );
    }
  });

  it('rejects points behind the camera and outside the film', () => {
    const behind = add(spec.position, scale(spec.direction, -10));
    expect(camera.connect(behind, width, height)).toBeNull();
    // Ahead of the pinhole but far off-axis: inside the forward hemisphere,
    // outside the film rectangle.
    const offAxis = add(spec.position, { x: 5000, y: 0, z: 1 });
    expect(camera.connect(offAxis, width, height)).toBeNull();
  });
});

describe('reference/film wave accounting', () => {
  it('deposit is uncounted; tallyWave adds one spp everywhere', () => {
    const film = new Film(2, 1);
    film.deposit(0, 0, [3, 6, 9]);
    film.tallyWave();
    film.tallyWave(); // a second wave with no deposits still counts
    expect(film.pixelXyz(0, 0)).toEqual([1.5, 3, 4.5]);
    expect(film.pixelXyz(1, 0)).toEqual([0, 0, 0]);
  });
});

describe('reference/light-tracer', () => {
  it('renders deterministically (slot-grid replay at image scale)', () => {
    const { scene, camera } = buildCornellBox(data, { spheres: false });
    const options = { width: 6, height: 6, waves: 2, maxDepth: 4, seed: 42 };
    const a = renderLightScene(scene, camera, observer, options);
    const b = renderLightScene(scene, camera, observer, options);
    for (let py = 0; py < 6; py++) {
      for (let px = 0; px < 6; px++) {
        expect(a.pixelXyz(px, py)).toEqual(b.pixelXyz(px, py));
      }
    }
  });

  it('cornell-blocks equality gate: LT and PT agree on mean image brightness', () => {
    // Two estimators of the same integral (all-diffuse scene, film-average
    // radiance): meanY ratio → 1. Registered bound, before any run: 5% at
    // this budget (12×12, 64 spp ≙ 64 waves, depth 16, independent seeds) —
    // combined Monte Carlo error, LT-dominated. Experiment 009 does the
    // quantitative version; this is the standing gate.
    const { scene, camera } = buildCornellBox(data, { spheres: false });
    const size = 12;
    const spp = 64;
    const maxDepth = 16;
    const pt = renderScene(scene, camera, observer, {
      width: size,
      height: size,
      samplesPerPixel: spp,
      maxDepth,
      seed: 2009,
    });
    const lt = renderLightScene(scene, camera, observer, {
      width: size,
      height: size,
      waves: spp,
      maxDepth,
      seed: 3009,
    });
    const ratio = meanY(lt, size, size) / meanY(pt, size, size);
    expect(ratio).toBeGreaterThan(0.95);
    expect(ratio).toBeLessThan(1.05);
  });

  it('is finite and non-black on the glass configuration (caustic side)', () => {
    const { scene, camera } = buildCornellBox(data, { spheres: true, glass: true });
    const film = renderLightScene(scene, camera, observer, {
      width: 8,
      height: 8,
      waves: 8,
      maxDepth: 8,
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
  });
});
