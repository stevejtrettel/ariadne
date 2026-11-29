// Independent radiometric anchor: a uniform emitter filling the view has
// radiance Le at every pixel, regardless of distance or field of view.
import { describe, expect, it } from 'vitest';
import { PinholeCamera, type PinholeCameraSpec } from '../../src/endpoints';
import { Lambertian } from '../../src/materials';
import { SampleStream } from '../../src/sampling';
import { EndpointSlot, baseAxis } from '../../src/sampling/dimensions';
import { ConstantSpectrum, type CieObserver } from '../../src/spectral';
import { LAMBDA_MAX, LAMBDA_MIN } from '../../src/spectral/wavelengths';
import { renderLightScene, renderScene, type Film } from '../../src/reference';
import { tracePath } from '../../src/reference/integrator';
import { traceLightPath } from '../../src/reference/light-tracer';
import type { Scene } from '../../src/reference/scene';

const Le = 2;
const lambdas = [450, 550, 650, 750] as const;
// A test sensor with unit integral in each channel. Flat radiance Le must
// therefore produce [Le, Le, Le], without wavelength-sampling noise.
const sensor: CieObserver = {
  at: () => {
    const response = 1 / (LAMBDA_MAX - LAMBDA_MIN);
    return [response, response, response];
  },
};

function fixture(distance: number, focalLength: number, filmWidth: number, extent = 1) {
  const camera: PinholeCameraSpec = {
    position: { x: 0, y: 0, z: 0 },
    direction: { x: 0, y: 0, z: 1 },
    up: { x: 0, y: 1, z: 0 },
    focalLength,
    filmWidth,
    filmHeight: filmWidth * 0.75,
  };
  // Similar triangles: the view cuts this rectangle out of z = distance.
  // extent > 1 adds emitting area outside the view, leaving its image alone.
  const x = (extent * camera.filmWidth * distance) / (2 * focalLength);
  const y = (extent * camera.filmHeight * distance) / (2 * focalLength);
  const scene: Scene = {
    lightIndex: 0,
    primitives: [
      {
        geometry: {
          kind: 'quad',
          vertices: [
            { x: -x, y: -y, z: distance },
            { x: -x, y, z: distance },
            { x, y, z: distance },
            { x, y: -y, z: distance },
          ],
        },
        material: new Lambertian(new ConstantSpectrum(0)),
        emission: new ConstantSpectrum(Le),
      },
    ],
  };
  return { scene, camera };
}

// Invert the quad's triangle warp to place a sample at rectangle coordinates
// (x,y) in (0,1)^2. This only chooses inputs; it supplies no estimator weights.
function atRectanglePoint(x: number, y: number): SampleStream {
  const [u, v] = y > x ? [0.5 * y * y, x / y] : [0.5 + 0.5 * x * x, (x - y) / x];
  return new SampleStream({
    value: (axis) =>
      axis === baseAxis(EndpointSlot.EmissionPosU)
        ? u
        : axis === baseAxis(EndpointSlot.EmissionPosV)
          ? v
          : 0.5,
  });
}

function mean(film: Film): number {
  let total = 0;
  for (let py = 0; py < film.height; py++) {
    for (let px = 0; px < film.width; px++) total += film.pixelXyz(px, py)[1];
  }
  return total / (film.width * film.height);
}

describe('camera normalization against uniform emitted radiance', () => {
  for (const distance of [0.5, 2, 32]) {
    for (const [focalLength, filmWidth] of [
      [0.035, 0.025],
      [1, 4],
    ] as const) {
      for (const [width, height] of [
        [1, 1],
        [7, 5],
      ] as const) {
        it(`both tracers: distance ${distance}, lens ${focalLength}/${filmWidth}, ${width}×${height}`, () => {
          const { scene, camera: spec } = fixture(distance, focalLength, filmWidth);
          const camera = new PinholeCamera(spec);
          for (let py = 0; py < height; py++) {
            for (let px = 0; px < width; px++) {
              // Pixel centers and two interior locations include near-corner rays.
              for (const jitter of [
                [0.5, 0.5],
                [0.13, 0.79],
                [0.83, 0.21],
              ] as const) {
                const ray = camera.generateRay(px, py, width, height, jitter);
                const pt = tracePath(
                  scene,
                  ray,
                  new SampleStream({ value: () => 0.5 }),
                  lambdas,
                  1,
                );
                for (const value of pt) expect(value).toBeCloseTo(Le, 11);

                // Screen right is world -x, screen down is world -y. Select
                // the corresponding equal-area stratum on the emitter,
                // independently of generateRay and connect.
                const stream = atRectanglePoint(
                  1 - (px + jitter[0]) / width,
                  1 - (py + jitter[1]) / height,
                );
                const lt = traceLightPath(scene, camera, stream, lambdas, 1, width, height);
                expect(lt).toHaveLength(1);
                expect(lt[0]).toMatchObject({ pixelX: px, pixelY: py });
                // One uniformly sampled point per pixel-sized emitter patch
                // completes a wave. Every contribution must be Le: no camera
                // Jacobian or implementation PDF appears in this oracle.
                for (const value of lt[0]!.value) expect(value).toBeCloseTo(Le, 11);
              }
            }
          }
        });
      }
    }
  }

  it('counts out-of-frame emission samples as zeros', () => {
    // Double both dimensions of the emitter: four equal-area quadrants, only one
    // of the four points below is in frame. Its weight is 4 Le, so the
    // unconditional mean is Le. Counting successful connections fails this.
    const { scene, camera: spec } = fixture(2, 1, 4, 2);
    const camera = new PinholeCamera(spec);
    let total = 0;
    let hits = 0;
    for (const y of [0.1, 0.6]) {
      for (const x of [0.1, 0.6]) {
        const splats = traceLightPath(scene, camera, atRectanglePoint(x, y), lambdas, 1, 1, 1);
        hits += splats.length;
        for (const splat of splats) total += splat.value[0];
      }
    }
    expect(hits).toBe(1);
    expect(total / 4).toBeCloseTo(Le, 12);
  });

  it('full render loops preserve brightness across resolutions and sample counts', () => {
    const { scene, camera } = fixture(2, 1, 4);
    for (const [width, height] of [
      [1, 1],
      [3, 2],
      [8, 6],
    ] as const) {
      for (const samples of [1, 7]) {
        const options = { width, height, maxDepth: 1, seed: 1903 };
        const pt = renderScene(scene, camera, sensor, { ...options, samplesPerPixel: samples });
        const lt = renderLightScene(scene, camera, sensor, { ...options, waves: samples });
        for (let py = 0; py < height; py++) {
          for (let px = 0; px < width; px++) {
            for (const value of pt.pixelXyz(px, py)) expect(value).toBeCloseTo(Le, 11);
          }
        }
        // LT occupancy is random, but every path deposits Le somewhere.
        // Hence the whole-image mean is exact, even for a single wave.
        expect(mean(lt)).toBeCloseTo(Le, 11);
      }
    }
  });

  it('full light render includes missed paths in its denominator', () => {
    const { scene, camera } = fixture(2, 1, 4, 2);
    const waves = 8192;
    const lt = renderLightScene(scene, camera, sensor, {
      width: 1,
      height: 1,
      maxDepth: 1,
      seed: 1903,
      waves,
    });
    // The one-pixel estimator is 4 Le with probability 1/4, otherwise zero.
    // Its variance is 3 Le². Register a six-standard-error bound, independent
    // of the realized seed; normalizing by successful paths gives 4 Le.
    expect(Math.abs(mean(lt) - Le)).toBeLessThan(6 * Le * Math.sqrt(3 / waves));
  });
});
