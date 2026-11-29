// Isolate the emissive-MIS distance convention on fixed CPU paths.
// Run: node --import tsx scripts/review-offset-impact.ts
// This is a paired f64 replay, not a GPU rendering or a total offset-bias bound.
import { readFileSync } from 'node:fs';
import { buildCornellBox } from '../src/reference/scene';
import { transcribeSample } from '../src/reference/render';
import { PinholeCamera } from '../src/endpoints/camera';
import { parseCieCsv, xyzContribution } from '../src/spectral/index';
import { euclidean } from '../src/propagator/euclidean';
import { dot, negate, sub } from '../src/geometry/vec';
import type { Vec3 } from '../src/geometry/vec';
import type { Spectral4 } from '../src/spectral';
const data = {
  geometryJson: readFileSync('data/cornell-box/geometry.json', 'utf8'),
  reflectanceCsv: readFileSync('data/cornell-box/reflectance.csv', 'utf8'),
  lightEmissionCsv: readFileSync('data/cornell-box/light-emission.csv', 'utf8'),
  cameraJson: readFileSync('data/cornell-box/camera.json', 'utf8'),
};
const observer = parseCieCsv(readFileSync('data/cie/CIE_xyz_1931_2deg.csv', 'utf8'));
const squareDistance = (a: Vec3, b: Vec3) => {
  const v = sub(a, b);
  return dot(v, v);
};
for (const [name, opts] of [
  ['blocks', { spheres: false }],
  ['spheres', { spheres: true }],
  ['glass', { spheres: true, glass: true }],
] as const) {
  const { scene, camera: spec } = buildCornellBox(data, opts),
    camera = new PinholeCamera(spec);
  let totalY = 0,
    deltaY = 0,
    absoluteSampleDeltaY = 0,
    emitterHits = 0,
    maxPdfRelativeChange = 0,
    maxWeightAbsoluteChange = 0;
  const offsets = [],
    fractions = [];
  const width = 32,
    height = 32,
    samples = 8;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let s = 0; s < samples; s++) {
        const record = transcribeSample(scene, camera, observer, x, y, s, {
          width,
          height,
          maxDepth: 8,
          seed: 411,
        });
        totalY += xyzContribution(
          observer,
          record.lambdas,
          record.radiance.map((v) => v / record.pdfSum) as Spectral4,
        )[1];
        let change = 0;
        for (let i = 1; i < record.bounces.length; i++) {
          const current = record.bounces[i]!,
            previous = record.bounces[i - 1]!,
            e = current.emissive;
          if (
            !current.hit ||
            !previous.hit ||
            !e ||
            e.pdfLightSolidAngle === null ||
            previous.event?.kind !== 'continuous'
          )
            continue;
          const p = previous.hit.position,
            n = previous.hit.normal,
            w = previous.event.wi;
          const o = euclidean.offsetOrigin(p, dot(w, n) < 0 ? negate(n) : n);
          const rx2 = squareDistance(p, current.hit.position),
            ro2 = squareDistance(o, current.hit.position);
          const pl = (e.pdfLightSolidAngle * ro2) / rx2,
            pb = previous.event.pdfSolidAngle;
          const newWeight = (pb * pb) / (pb * pb + pl * pl);
          const emittedY = xyzContribution(
            observer,
            record.lambdas,
            e.contribution.map((v) => v / record.pdfSum) as Spectral4,
          )[1];
          change += emittedY * (newWeight / e.misWeight - 1);
          emitterHits++;
          maxPdfRelativeChange = Math.max(maxPdfRelativeChange, Math.abs(ro2 / rx2 - 1));
          maxWeightAbsoluteChange = Math.max(
            maxWeightAbsoluteChange,
            Math.abs(newWeight - e.misWeight),
          );
          const delta = Math.sqrt(squareDistance(p, o));
          offsets.push(delta);
          fractions.push(delta / Math.sqrt(rx2));
        }
        deltaY += change;
        absoluteSampleDeltaY += Math.abs(change);
      }
  const q = (a: number[], p: number) => a.sort((a, b) => a - b)[Math.floor(p * (a.length - 1))];
  console.log(
    JSON.stringify({
      name,
      paths: width * height * samples,
      emitterHits,
      cpuMeanY: totalY / (width * height * samples),
      isolatedWavefrontDistanceChangePercent: (100 * deltaY) / totalY,
      absolutePairedSampleChangePercent: (100 * absoluteSampleDeltaY) / totalY,
      maxPdfRelativeChange,
      maxWeightAbsoluteChange,
      offset: { median: q(offsets, 0.5), max: q(offsets, 1) },
      offsetOverDistance: { median: q(fractions, 0.5), max: q(fractions, 1) },
    }),
  );
}
