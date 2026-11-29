// Diagnostic for design/10 section 2; no production mutations.
// Run: node --import tsx scripts/review-offset-geometry.ts
// Integrates actual CPU contributions. Alternative weights and wavefront
// arithmetic are f64 replays, not additional renderer modes or GPU runs.
import { tracePath } from '../src/reference/integrator';
import {
  diffusePlaneFixture,
  gauss8,
  pointRadiance,
  rectangleSample,
} from '../tests/reference/fixtures/diffuse-plane';
import { euclidean } from '../src/propagator/euclidean';
import { SampleStream } from '../src/sampling/index';
import { BounceSlot, bounceAxis } from '../src/sampling/dimensions';
import type { NeeTranscript, EmissiveTranscript } from '../src/reference/transcript';
import type { Scene } from '../src/reference/scene';
import type { Vec3 } from '../src/geometry/vec';
const f = diffusePlaneFixture(0.6, 1, 0.5);
for (const baseZ of [0, 1024]) {
  const x = { x: 0, y: 0, z: baseZ },
    o = euclidean.offsetOrigin(x, { x: 0, y: 0, z: 1 });
  const delta = o.z - baseZ,
    h = 1 - delta;
  const scene: Scene = {
    ...f.scene,
    primitives: f.scene.primitives.map((p) => {
      if (p.geometry.kind !== 'quad') throw Error('Fixture must contain only quads');
      const move = (v: Vec3) => ({ ...v, z: v.z + baseZ });
      const [a, b, c, d] = p.geometry.vertices;
      return { ...p, geometry: { ...p.geometry, vertices: [move(a), move(b), move(c), move(d)] } };
    }),
  };
  for (const cells of [1, 2, 4]) {
    let neeOnly = 0,
      bsdfOnly = 0,
      cpuPower = 0,
      cpuBalance = 0,
      wavefrontFormulaReplay = 0,
      shiftedPower = 0,
      physicalAreaPower = 0,
      physicalAreaBalance = 0;
    let maxCpuWeightDefect = 0,
      maxWfWeightDefect = 0;
    for (let ix = 0; ix < cells; ix++)
      for (let iy = 0; iy < cells; iy++)
        for (const [gx, wx] of gauss8)
          for (const [gy, wy] of gauss8) {
            const sx = -1 + (2 * ix + gx + 1) / cells,
              sy = -1 + (2 * iy + gy + 1) / cells,
              areaWeight = (wx * wy) / (cells * cells);
            const r2o = sx * sx + sy * sy + h * h,
              r2x = sx * sx + sy * sy + 1;
            const [lu, lv] = rectangleSample((sx + 1) / 2, (sy + 1) / 2),
              phi = Math.atan2(sy, sx) / (2 * Math.PI);
            const values = new Map([
              [bounceAxis(0, BounceSlot.LightU), lu],
              [bounceAxis(0, BounceSlot.LightV), lv],
              [bounceAxis(0, BounceSlot.BsdfU), (sx * sx + sy * sy) / r2o],
              [bounceAxis(0, BounceSlot.BsdfV), phi < 0 ? phi + 1 : phi],
            ]);
            const neeRecords: NeeTranscript[] = [],
              emissions: EmissiveTranscript[] = [];
            tracePath(
              scene,
              { origin: { x: 0, y: 0, z: baseZ + 0.5 }, direction: { x: 0, y: 0, z: -1 } },
              new SampleStream({ value: (axis) => values.get(axis) ?? 0.5 }),
              [450, 550, 650, 750],
              2,
              {
                nee: (n) => {
                  if (n.contribution && n.contribution[0] > 0) neeRecords.push(n);
                },
                emissive: (e) => emissions.push(e),
              },
            );
            const nee = neeRecords[0],
              em = emissions[0];
            if (
              !nee?.contribution ||
              nee.misWeight === null ||
              nee.pdfSolidAngle === null ||
              !em ||
              em.pdfLightSolidAngle === null
            )
              throw Error('missing route');
            const unweightedNee = nee.contribution[0] / nee.misWeight,
              unweightedHit = em.contribution[0] / em.misWeight;
            // Actual source-area density of the cosine direction traced from o.
            const pbArea = (h * h) / (Math.PI * r2o * r2o);
            const a = unweightedNee / 4,
              b = unweightedHit * pbArea;
            const pbx = 1 / (Math.PI * Math.sqrt(r2x)),
              pbo = h / (Math.PI * Math.sqrt(r2o));
            const plx = nee.pdfSolidAngle,
              plHybrid = em.pdfLightSolidAngle,
              plo = (0.25 * r2o * Math.sqrt(r2o)) / h;
            const power = (p: number, q: number) => (p * p) / (p * p + q * q);
            neeOnly += areaWeight * a;
            bsdfOnly += areaWeight * b;
            cpuPower += areaWeight * (nee.contribution[0] / 4 + em.contribution[0] * pbArea);
            cpuBalance += areaWeight * ((a * plx) / (plx + pbx) + (b * pbo) / (pbo + plHybrid));
            const wbWf = power(pbo, plo);
            wavefrontFormulaReplay += areaWeight * (a * nee.misWeight + b * wbWf);
            shiftedPower += areaWeight * b * (power(plo, pbo) + wbWf);
            // A separate target and proposal are possible. Retain the physical
            // integrand a, use the actual area proposal pbArea, and divide by that
            // proposal in the BSDF estimator. This local fixture has common support;
            // the calculation is not a proposed fix for occlusion or delta paths.
            const lightAreaWeight = power(0.25, pbArea);
            physicalAreaPower +=
              areaWeight * (a * lightAreaWeight + b * (a / b) * (1 - lightAreaWeight));
            const lightBalanceWeight = 0.25 / (0.25 + pbArea);
            physicalAreaBalance +=
              areaWeight * (a * lightBalanceWeight + b * (a / b) * (1 - lightBalanceWeight));
            maxCpuWeightDefect = Math.max(
              maxCpuWeightDefect,
              Math.abs(nee.misWeight + em.misWeight - 1),
            );
            maxWfWeightDefect = Math.max(maxWfWeightDefect, Math.abs(nee.misWeight + wbWf - 1));
          }
    console.log(
      JSON.stringify({
        baseZ,
        cells,
        delta,
        ideal: pointRadiance(f, 0, 0),
        shiftedTarget: pointRadiance({ ...f, height: h }, 0, 0),
        neeOnly,
        bsdfOnly,
        cpuPower,
        cpuBalance,
        wavefrontFormulaReplay,
        shiftedPower,
        physicalAreaPower,
        physicalAreaBalance,
        maxCpuWeightDefect,
        maxWfWeightDefect,
      }),
    );
  }
}
const a = { x: 0, y: 0, z: 0 },
  b = { x: 0, y: 0, z: 2 };
const oa = euclidean.offsetOrigin(a, { x: 0, y: 0, z: 1 }),
  ob = euclidean.offsetOrigin(b, { x: 0, y: 0, z: -1 });
console.log(
  JSON.stringify({
    reversal: { a, b, oa, ob, forward: 1 / (b.z - oa.z) ** 2, reverse: 1 / (ob.z - a.z) ** 2 },
  }),
);
