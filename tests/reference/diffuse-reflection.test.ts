import { describe, expect, it } from 'vitest';
import { PinholeCamera } from '../../src/endpoints';
import { normalize } from '../../src/geometry/vec';
import { Mirror } from '../../src/materials';
import { ConstantSpectrum } from '../../src/spectral';
import { SampleStream } from '../../src/sampling';
import { BounceSlot, EndpointSlot, baseAxis, bounceAxis } from '../../src/sampling/dimensions';
import { renderLightScene, renderScene } from '../../src/reference';
import { tracePath } from '../../src/reference/integrator';
import { traceLightPath } from '../../src/reference/light-tracer';
import {
  diffusePlaneFixture,
  gauss8,
  pixelRadiance,
  pointRadiance,
  rectangleSample,
  unitSensor,
} from './fixtures/diffuse-plane';

const lambdas = [450, 550, 650, 750] as const;
function stream(values: readonly (readonly [number, number])[]): SampleStream {
  const map = new Map(values);
  return new SampleStream({ value: (axis) => map.get(axis) ?? 0.5 });
}

describe('one diffuse reflection: independent radiometric anchors', () => {
  it('rectangle oracle has the centered-square value and stable pixel integration', () => {
    const f = diffusePlaneFixture();
    // At the center, four identical edges give this elementary expression.
    const expected = (f.rho * f.Le * 4 * Math.atan(1 / Math.sqrt(5))) / (Math.PI * Math.sqrt(5));
    expect(pointRadiance(f, 0, 0)).toBeCloseTo(expected, 14);
    for (let py = 0; py < 3; py++)
      for (let px = 0; px < 3; px++) {
        expect(pixelRadiance(f, px, py, 3, 3)).toBeCloseTo(pixelRadiance(f, px, py, 3, 3, 2), 10);
      }
  });

  it.each([0.2, 0.6, 1].flatMap((rho) => [1, 2, 3].map((maxDepth) => ({ rho, maxDepth }))))(
    'camera tracer integrates to the analytic answer, albedo $rho, depth $maxDepth',
    ({ rho, maxDepth }) => {
      const f = diffusePlaneFixture(rho);
      for (const [x, y] of [
        [0, 0],
        [1, 1],
        [-1, 0.3],
      ] as const) {
        let neeMean = 0,
          hitMean = 0;
        for (const [sx, wx] of gauss8)
          for (const [sy, wy] of gauss8) {
            const dx = sx - x,
              dy = sy - y;
            const r2 = dx * dx + dy * dy + f.height * f.height;
            const [lu, lv] = rectangleSample((sx + 1) / 2, (sy + 1) / 2);
            const phi = Math.atan2(dy, dx) / (2 * Math.PI);
            const samples = stream([
              [bounceAxis(0, BounceSlot.LightU), lu],
              [bounceAxis(0, BounceSlot.LightV), lv],
              [bounceAxis(0, BounceSlot.BsdfU), (dx * dx + dy * dy) / r2],
              [bounceAxis(0, BounceSlot.BsdfV), phi < 0 ? phi + 1 : phi],
            ]);
            // Both strategies visit the same selected source point. Integrate
            // their contributions with their respective input laws, independently
            // of the PDF and MIS weights reported by the renderer.
            let nee = 0,
              hit = 0;
            tracePath(
              f.scene,
              {
                origin: f.camera.position,
                direction: normalize({ x: x, y: y, z: -f.camera.position.z }),
              },
              samples,
              lambdas,
              maxDepth,
              {
                nee: (n) => {
                  nee += n.contribution?.[0] ?? 0;
                  if (n.contribution && n.contribution[0] > 0) {
                    if (maxDepth === 1) expect(n.misWeight).toBe(1);
                    else expect(n.misWeight).toBeLessThan(1);
                  }
                },
                emissive: (e) => {
                  hit += e.contribution[0];
                },
              },
            );
            neeMean += (wx * wy * nee) / 4; // uniform area on the 2×2 emitter
            // Cosine-sampled directions pulled back to source area:
            // p_A = cos(receiver) cos(source)/(pi r²) = h²/(pi r⁴).
            hitMean += (wx * wy * hit * f.height ** 2) / (Math.PI * r2 * r2);
          }
        expect(neeMean).toBeGreaterThan(0);
        if (maxDepth === 1) expect(hitMean).toBe(0);
        else expect(hitMean).toBeGreaterThan(0);
        // Ray spawning perturbs the BSDF-hit endpoint by O(1e-5); the oracle
        // deliberately describes the unperturbed scene. No fitted correction.
        expect(Math.abs(neeMean + hitMean - pointRadiance(f, x, y))).toBeLessThan(2e-5);
      }
    },
  );

  it.each([0, 0.2, 0.6, 1])(
    'light tracer deposits the independently predicted weight, albedo %s',
    (rho) => {
      for (const cameraHeight of [0.5, 1, 1.5]) {
        const f = diffusePlaneFixture(rho, 2, cameraHeight);
        const camera = new PinholeCamera(f.camera);
        const [u, v] = rectangleSample(0.4, 0.65); // emitter point (-0.2, 0.3, 2)
        for (const radiusSquared of [0, 0.04, 0.16])
          for (const azimuth of [0, 0.25, 0.6]) {
            const splats = traceLightPath(
              f.scene,
              camera,
              stream([
                [baseAxis(EndpointSlot.EmissionPosU), u],
                [baseAxis(EndpointSlot.EmissionPosV), v],
                [baseAxis(EndpointSlot.EmissionDirU), radiusSquared],
                [baseAxis(EndpointSlot.EmissionDirV), azimuth],
              ]),
              lambdas,
              1,
              3,
              3,
            );
            expect(splats).toHaveLength(1);
            // Emitted power packet pi*A_light*Le; diffuse f=rho/pi; conversion
            // from receiver area to normalized film area gives 1/A_view. The
            // resulting splat is independent of incidence and viewing angles.
            const expected = (rho * f.Le * 4) / f.viewSize ** 2;
            for (const value of splats[0]!.value) expect(value).toBeCloseTo(expected, 12);
          }
      }
    },
  );

  it('applies the cutoff rule after an earlier reflection too', () => {
    const f = diffusePlaneFixture();
    // Camera travels +x to a small mirror at (1,0,1), which reflects down
    // onto the receiver. The chosen source point is clear of the mirror.
    const radius = 0.2;
    const offset = radius / Math.sqrt(2);
    const scene = {
      ...f.scene,
      primitives: [
        ...f.scene.primitives,
        {
          geometry: {
            kind: 'sphere' as const,
            radius,
            center: { x: 1 + offset, y: 0, z: 1 + offset },
          },
          material: new Mirror(new ConstantSpectrum(1)),
        },
      ],
    };
    const [u, v] = rectangleSample(0.25, 0.6);
    for (const maxDepth of [2, 3]) {
      const visited: number[] = [];
      const weights: number[] = [];
      tracePath(
        scene,
        { origin: { x: 0, y: 0, z: 1 }, direction: { x: 1, y: 0, z: 0 } },
        stream([
          [bounceAxis(1, BounceSlot.LightU), u],
          [bounceAxis(1, BounceSlot.LightV), v],
        ]),
        lambdas,
        maxDepth,
        {
          hit: (hit) => {
            visited.push(hit.prim);
          },
          nee: (n) => {
            if (n.contribution && n.contribution[0] > 0) weights.push(n.misWeight!);
          },
        },
      );
      expect(visited.slice(0, 2)).toEqual([2, 1]);
      expect(weights).toHaveLength(1);
      if (maxDepth === 2) expect(weights[0]).toBe(1);
      else expect(weights[0]).toBeLessThan(1);
    }
  });

  it.each([1, 2])('both full render loops recover the analytic pixels at depth %s', (maxDepth) => {
    const f = diffusePlaneFixture();
    const width = 3,
      height = 3,
      samples = 16384;
    // One hit iteration has receiver NEE alone; two also include the
    // competing BSDF hit on the emitter. Both estimate one reflection.
    const options = { width, height, maxDepth, seed: 411 };
    const pt = renderScene(f.scene, f.camera, unitSensor, { ...options, samplesPerPixel: samples });
    const lt = renderLightScene(f.scene, f.camera, unitSensor, {
      ...options,
      seed: 977,
      waves: samples,
    });
    for (let py = 0; py < height; py++)
      for (let px = 0; px < width; px++) {
        const expected = pixelRadiance(f, px, py, width, height);
        // Each light path gives S or zero to this pixel. One wave has N paths:
        // E[pixel]=N*S*p, variance of its mean=N*S²*p*(1-p)/waves.
        const S = (f.rho * f.Le * 4) / f.viewSize ** 2,
          N = width * height;
        const p = expected / (N * S);
        const lightBound = 6 * Math.sqrt((N * S * S * p * (1 - p)) / samples) + 1e-4;
        for (let lane = 0; lane < 3; lane++) {
          // A fixed absolute MC bound registered before running; the much
          // tighter deterministic integration above checks the camera mean.
          expect(Math.abs(pt.pixelXyz(px, py)[lane]! - expected)).toBeLessThan(0.015);
          expect(Math.abs(lt.pixelXyz(px, py)[lane]! - expected)).toBeLessThan(lightBound);
        }
      }
  });
});
