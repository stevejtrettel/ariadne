// An emitter and a matte receiver on parallel planes. The camera sits
// between them, facing the receiver; the emitter is outside its view.
import type { PinholeCameraSpec } from '../../../src/endpoints';
import type { QuadGeometry } from '../../../src/geometry/primitives';
import { Lambertian } from '../../../src/materials';
import type { Scene } from '../../../src/reference/scene';
import { ConstantSpectrum, type CieObserver } from '../../../src/spectral';
import { LAMBDA_MAX, LAMBDA_MIN } from '../../../src/spectral/wavelengths';

export function diffusePlaneFixture(rho = 0.6, height = 2, cameraHeight = height / 2) {
  const Le = 2;
  const lightHalfSize = 1;
  const viewSize = 3;
  function quad(z: number, halfSize: number, up: boolean): QuadGeometry {
    const v = [
      { x: -halfSize, y: -halfSize, z },
      { x: -halfSize, y: halfSize, z },
      { x: halfSize, y: halfSize, z },
      { x: halfSize, y: -halfSize, z },
    ] as const;
    return { kind: 'quad', vertices: up ? [v[0], v[3], v[2], v[1]] : v };
  }
  const scene: Scene = {
    lightIndex: 0,
    primitives: [
      {
        geometry: quad(height, lightHalfSize, false),
        material: new Lambertian(new ConstantSpectrum(0)),
        emission: new ConstantSpectrum(Le),
      },
      { geometry: quad(0, 2, true), material: new Lambertian(new ConstantSpectrum(rho)) },
    ],
  };
  const camera: PinholeCameraSpec = {
    position: { x: 0, y: 0, z: cameraHeight },
    direction: { x: 0, y: 0, z: -1 },
    up: { x: 0, y: 1, z: 0 },
    focalLength: 1,
    filmWidth: viewSize / cameraHeight,
    filmHeight: viewSize / cameraHeight,
  };
  return { scene, camera, rho, Le, height, lightHalfSize, viewSize };
}

// Unit-integral sensor, so flat spectral radiance L gives [L,L,L] exactly.
export const unitSensor: CieObserver = {
  at: () => {
    const r = 1 / (LAMBDA_MAX - LAMBDA_MIN);
    return [r, r, r];
  },
};

// Independent closed-form irradiance integral. In the source plane,
// div((x,y)/(h²+x²+y²)) = 2h²/(h²+x²+y²)². The boundary integral over
// four rectangle edges therefore integrates the two-cosine/r² kernel.
// It uses neither a renderer PDF nor a camera connection.
export function pointRadiance(
  f: ReturnType<typeof diffusePlaneFixture>,
  x: number,
  y: number,
): number {
  const x0 = -f.lightHalfSize - x,
    x1 = f.lightHalfSize - x;
  const y0 = -f.lightHalfSize - y,
    y1 = f.lightHalfSize - y;
  function edge(a: number, lo: number, hi: number): number {
    const s = Math.sqrt(f.height ** 2 + a * a);
    return (a / s) * (Math.atan(hi / s) - Math.atan(lo / s));
  }
  const projectedSolidAngle =
    (edge(x1, y0, y1) - edge(x0, y0, y1) + edge(y1, x0, x1) - edge(y0, x0, x1)) / 2;
  return (f.rho * f.Le * projectedSolidAngle) / Math.PI;
}

// Eight-point Gauss-Legendre rule on [-1,1]. Used only for deterministic
// integration in the tests; these are not production sampling weights.
export const gauss8 = (
  [
    [0.1834346424956498, 0.362683783378362],
    [0.525532409916329, 0.3137066458778873],
    [0.7966664774136267, 0.2223810344533745],
    [0.9602898564975363, 0.1012285362903763],
  ] as const
).flatMap(
  ([x, w]) =>
    [
      [-x, w],
      [x, w],
    ] as const,
);

export function pixelRadiance(
  f: ReturnType<typeof diffusePlaneFixture>,
  px: number,
  py: number,
  width: number,
  height: number,
  subdivisions = 1,
): number {
  let sum = 0;
  for (let sy = 0; sy < subdivisions; sy++)
    for (let sx = 0; sx < subdivisions; sx++) {
      for (const [gx, wx] of gauss8)
        for (const [gy, wy] of gauss8) {
          const u = (sx + (gx + 1) / 2) / subdivisions;
          const v = (sy + (gy + 1) / 2) / subdivisions;
          const x = ((px + u) / width - 0.5) * f.viewSize;
          const y = (0.5 - (py + v) / height) * f.viewSize;
          sum += (wx * wy * pointRadiance(f, x, y)) / (4 * subdivisions ** 2);
        }
    }
  return sum;
}

// Inverse triangle warp: select a known point in the emitter rectangle.
export function rectangleSample(x: number, y: number): readonly [number, number] {
  return y > x ? [0.5 * y * y, x / y] : [0.5 + 0.5 * x * x, (x - y) / x];
}
