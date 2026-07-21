// Estimator correctness. The quantitative anchor: in a floor+light-only
// scene, depth-2 path tracing is *exactly* direct illumination (a second hit
// is the light or the open sky, never another bounce surface), so the full
// NEE + MIS + measure-conversion estimator must converge to the direct
// lighting integral — which we compute independently by numeric quadrature.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HashProvider, SampleStream } from '../../src/sampling';
import { ConstantSpectrum, parseSpectraCsv, pathWavelengths } from '../../src/spectral';
import { vec3 } from '../../src/geometry';
import { Lambertian } from '../../src/materials';
import { tracePath, type Primitive, type Scene } from '../../src/reference';

const reflectanceCsv = readFileSync('data/cornell-box/reflectance.csv', 'utf8');
const white = parseSpectraCsv(reflectanceCsv).get('white')!;

// Floor at y = 0 (front face up), light 120×120 at y = 200 (front face down),
// nothing else: the direct-only scene.
const floor: Primitive = {
  geometry: {
    kind: 'quad',
    vertices: [vec3(300, 0, -300), vec3(-300, 0, -300), vec3(-300, 0, 300), vec3(300, 0, 300)],
  },
  material: new Lambertian(white),
};
const LE = 10;
const light: Primitive = {
  geometry: {
    kind: 'quad',
    vertices: [vec3(60, 200, -60), vec3(60, 200, 60), vec3(-60, 200, 60), vec3(-60, 200, -60)],
  },
  material: new Lambertian(new ConstantSpectrum(0)),
  emission: new ConstantSpectrum(LE),
};
const scene: Scene = { primitives: [floor, light], lightIndex: 1 };

// Direct radiance leaving the floor point P toward the camera, by quadrature:
// L = ∫ Le·(ρ/π)·cosθs·cosθl/d² dA over the light quad.
function directByQuadrature(px: number, pz: number, rho: number): number {
  const N = 400;
  let sum = 0;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const lx = -60 + (120 * (i + 0.5)) / N;
      const lz = -60 + (120 * (j + 0.5)) / N;
      const dx = lx - px;
      const dy = 200;
      const dz = lz - pz;
      const d2 = dx * dx + dy * dy + dz * dz;
      const cosS = dy / Math.sqrt(d2);
      const cosL = dy / Math.sqrt(d2); // light faces straight down
      sum += ((cosS * cosL) / d2) * (120 / N) * (120 / N);
    }
  }
  return LE * (rho / Math.PI) * sum;
}

describe('reference/integrator', () => {
  it('NEE + MIS estimator converges to the quadrature direct lighting', () => {
    // Camera ray straight down onto the floor at P = (100, 0, -25) — outside
    // the light's [−60, 60]² footprint, so the ray reaches the floor rather
    // than the light's back face.
    const ray = { origin: vec3(100, 400, -25), direction: vec3(0, -1, 0) };
    // Fixed wavelength set so the albedo is a known scalar per lane.
    const lambdas = pathWavelengths(0.5);
    const N = 4000;
    let mean = 0;
    for (let s = 0; s < N; s++) {
      const stream = new SampleStream(
        new HashProvider({ pixelX: 7, pixelY: 11, sampleIndex: s, seed: 1 }),
      );
      const radiance = tracePath(scene, ray, stream, lambdas, 2);
      mean += radiance[0] / N;
    }
    const expected = directByQuadrature(100, -25, white.at(lambdas[0]));
    expect(Math.abs(mean - expected) / expected).toBeLessThan(0.05);
  });

  it('is a pure function of the sample key (replay)', () => {
    const ray = { origin: vec3(0, 400, 0), direction: vec3(0, -1, 0) };
    const lambdas = pathWavelengths(0.25);
    const trace = () =>
      tracePath(
        scene,
        ray,
        new SampleStream(new HashProvider({ pixelX: 3, pixelY: 5, sampleIndex: 9, seed: 2 })),
        lambdas,
        8,
      );
    expect(trace()).toEqual(trace());
  });

  it('sees emission when looking at the light front face, none from behind', () => {
    const lambdas = pathWavelengths(0.5);
    const stream = () =>
      new SampleStream(new HashProvider({ pixelX: 0, pixelY: 0, sampleIndex: 0, seed: 3 }));
    const fromBelow = tracePath(
      scene,
      { origin: vec3(0, 100, 0), direction: vec3(0, 1, 0) },
      stream(),
      lambdas,
      1,
    );
    // Pinhole camera is a delta endpoint: first-hit emission is unweighted Le.
    expect(fromBelow[0]).toBeCloseTo(LE, 12);
    const fromAbove = tracePath(
      scene,
      { origin: vec3(0, 300, 0), direction: vec3(0, -1, 0) },
      stream(),
      lambdas,
      1,
    );
    // Back face emits nothing; with depth 1 the floor below is never reached.
    expect(fromAbove[0]).toBe(0);
  });
});
