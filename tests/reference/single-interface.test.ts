// Analytic anchors for design/11. One interface: no exit factor can cancel
// an incorrect transmission weight. Both estimators must recover the
// independently derived radiometric values.
import { describe, expect, it } from 'vitest';
import { PinholeCamera } from '../../src/endpoints';
import type { QuadGeometry } from '../../src/geometry/primitives';
import { Dielectric, Lambertian, refractDirection } from '../../src/materials';
import { SampleStream } from '../../src/sampling';
import { BaseSlot, BounceSlot, bounceAxis } from '../../src/sampling/dimensions';
import { ConstantSpectrum } from '../../src/spectral';
import { tracePath } from '../../src/reference/integrator';
import { traceLightPath } from '../../src/reference/light-tracer';
import { LightTranscriptBuilder } from '../../src/reference/light-transcript';
import type { Scene } from '../../src/reference/scene';

const lambdas = [450, 550, 650, 750] as const;
const emission = 2;
const albedo = 0.6;
const area = 4;

function quad(z: number, normalZ: number): QuadGeometry {
  const vertices = [
    { x: -1, y: -1, z },
    { x: -1, y: 1, z },
    { x: 1, y: 1, z },
    { x: 1, y: -1, z },
  ] as const;
  return {
    kind: 'quad',
    vertices: normalZ < 0 ? vertices : [vertices[0], vertices[3], vertices[2], vertices[1]],
  };
}

function stream(lobe: number): SampleStream {
  const values = new Map([
    // Barycentric weights (1/4, 1/2, 1/4): an interior emitter point.
    [BaseSlot.FilmX, 9 / 32],
    [BaseSlot.FilmY, 1 / 3],
    [BaseSlot.LensU, 0], // normal emission
    [BaseSlot.LensV, 0],
    [bounceAxis(0, BounceSlot.BsdfLobe), lobe],
  ]);
  return new SampleStream({ value: (axis) => values.get(axis) ?? 0.5 });
}

function fixture(side: number, eta: number) {
  const scene: Scene = {
    lightIndex: 0,
    primitives: [
      {
        geometry: quad(side, -side),
        material: new Lambertian(new ConstantSpectrum(0)),
        emission: new ConstantSpectrum(emission),
      },
      {
        geometry: quad(0, 1), // glass occupies z < 0
        material: new Dielectric(eta, new ConstantSpectrum(1)),
      },
      {
        geometry: quad(-side, side),
        material: new Lambertian(new ConstantSpectrum(albedo)),
      },
    ],
  };
  // Winding swaps x and y of the sampled emitter point for side = -1.
  const x = -0.5 * side;
  const y = 0.5 * side;
  const camera = new PinholeCamera({
    position: { x, y, z: -0.5 * side },
    direction: { x: 0, y: 0, z: -side },
    up: { x: 0, y: 1, z: 0 },
    focalLength: 1,
    filmWidth: 1,
    filmHeight: 1,
  });
  const record = new LightTranscriptBuilder();
  const splats = traceLightPath(scene, camera, stream(0.5), lambdas, 2, 1, 1, {
    hooks: record,
    identity: { family: 'light', key: { pixelX: 0, pixelY: 0, sampleIndex: 0, seed: 0 } },
    pdfSum: 1,
  });
  return { scene, splats, record: record.record };
}

describe('single-interface transport: independent radiometric anchors', () => {
  it('Snell maps an angular annulus to the independently predicted projected solid angle', () => {
    // Integral of cos(theta) d(omega) over a full annulus is
    // pi * (sin(theta_2)^2 - sin(theta_1)^2).
    const eta = 1.5;
    const sin1 = 0.2;
    const sin2 = 0.8;
    const refracted = [sin1, sin2].map((s) => {
      const c = Math.sqrt(1 - s * s);
      return refractDirection({ x: s, y: 0, z: c }, { x: 0, y: 0, z: 1 }, c, eta);
    });
    const projectedBefore = Math.PI * (sin2 ** 2 - sin1 ** 2);
    const projectedAfter = Math.PI * (refracted[1]!.x ** 2 - refracted[0]!.x ** 2);
    expect(eta ** 2 * projectedAfter).toBeCloseTo(projectedBefore, 12);
  });

  describe.each([
    { name: 'air to glass', side: 1, eta: 1.5 },
    { name: 'glass to air', side: -1, eta: 1.5 },
    { name: 'matched indices (control)', side: 1, eta: 1 },
  ])('$name (physical light direction)', ({ side, eta }) => {
    const F = ((eta - 1) / (eta + 1)) ** 2; // independent normal-incidence value
    const transmission = 1 - F;

    it('fixture reaches the receiver after exactly one transmission and deposits there', () => {
      const { record, splats } = fixture(side, eta);
      expect(record.vertices.map((v) => v.hit?.prim)).toEqual([1, 2]);
      expect(record.vertices[0]!.event).toMatchObject({ kind: 'delta', lobe: 'transmit' });
      expect(splats).toHaveLength(1);
      expect(splats[0]!.value.every((v) => Number.isFinite(v) && v > 0)).toBe(true);
      expect(
        record.connections.flatMap((c) =>
          c.kind === 'camera' && c.contribution !== null ? [c.fromVertex] : [],
        ),
      ).toEqual([1]);
    });

    it.each([0, 0.6])('camera tracer recovers radiance with source-angle sine %s', (sinSource) => {
      const { scene } = fixture(side, eta);
      const nSource = side > 0 ? 1 : eta;
      const nSensor = side > 0 ? eta : 1;
      const sinSensor = (nSource / nSensor) * sinSource;
      const cosSource = Math.sqrt(1 - sinSource ** 2);
      const cosSensor = Math.sqrt(1 - sinSensor ** 2);
      // Fresnel at the physical source side, independently of the sampler's
      // convention (which starts from the sensor side).
      const rs =
        (nSource * cosSource - nSensor * cosSensor) / (nSource * cosSource + nSensor * cosSensor);
      const rp =
        (nSensor * cosSource - nSource * cosSensor) / (nSensor * cosSource + nSource * cosSensor);
      const reflectance = (rs ** 2 + rp ** 2) / 2;
      const ray = {
        origin: { x: (-0.5 * sinSensor) / cosSensor, y: 0.1, z: -0.5 * side },
        direction: { x: sinSensor, y: 0, z: side * cosSensor },
      };
      // Enumerate both Fresnel branches, rather than a noisy render. The
      // camera fixture omits the receiver: its reflected branch escapes.
      const cameraScene = { ...scene, primitives: scene.primitives.slice(0, 2) };
      const reflected = tracePath(cameraScene, ray, stream(reflectance / 2), lambdas, 2);
      const transmitted = tracePath(cameraScene, ray, stream((1 + reflectance) / 2), lambdas, 2);
      for (let lane = 0; lane < 4; lane++) {
        // For eta=1 the reflection branch has zero probability.
        const mean = reflectance * reflected[lane]! + (1 - reflectance) * transmitted[lane]!;
        expect(mean).toBeCloseTo((1 - reflectance) * (nSensor / nSource) ** 2 * emission, 12);
      }
    });

    it('transmitted light packet conserves power after Fresnel branch averaging', () => {
      const { record } = fixture(side, eta);
      const incidentPacketPower = Math.PI * area * emission;
      const transmittedPacketPower = record.vertices[0]!.throughputAfter![0];
      expect((transmission * transmittedPacketPower) / incidentPacketPower).toBeCloseTo(
        transmission,
        12,
      );
    });

    it('receiver splat has the normalization derived from incident power', () => {
      const { splats } = fixture(side, eta);
      // Emission sample: pi*A*Le. Receiver: rho/pi. Camera on-axis,
      // fl=1, film area=1, distance=1/2: importance/distance^2 = 4.
      // Fresnel reflection sends the ray away from the receiver, contributing 0.
      const expected = transmission * area * emission * albedo * 4;
      expect(transmission * splats[0]!.value[0]).toBeCloseTo(expected, 12);
    });
  });
});
