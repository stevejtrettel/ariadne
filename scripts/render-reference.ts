// Render the milestone-1 scenes with the CPU reference and write PPM images.
// Usage: npm run render:ref [-- <size> <spp>]   (defaults: 256, 32)
// Output: out/cornell.ppm, out/cornell-blocks.ppm, out/ball.ppm

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { buildBallOnPlane, buildCornellBox, renderScene } from '../first-attempt/src/reference';
import { parseCieCsv } from '../first-attempt/src/spectral';

const size = Number(process.argv[2] ?? 256);
const spp = Number(process.argv[3] ?? 32);

const data = {
  geometryJson: readFileSync('data/cornell-box/geometry.json', 'utf8'),
  reflectanceCsv: readFileSync('data/cornell-box/reflectance.csv', 'utf8'),
  lightEmissionCsv: readFileSync('data/cornell-box/light-emission.csv', 'utf8'),
  cameraJson: readFileSync('data/cornell-box/camera.json', 'utf8'),
};
const observer = parseCieCsv(readFileSync('data/cie/CIE_xyz_1931_2deg.csv', 'utf8'));

// The measured SPD's units are arbitrary (data README); this exposure maps the
// Cornell interior into a pleasing sRGB range at Le ≈ 18 peak.
const EXPOSURE = 0.02;

mkdirSync('out', { recursive: true });

const jobs: [string, ReturnType<typeof buildCornellBox>][] = [
  ['cornell', buildCornellBox(data)],
  ['cornell-glass', buildCornellBox(data, { glass: true })],
  ['cornell-blocks', buildCornellBox(data, { spheres: false })],
  ['ball', buildBallOnPlane(data)],
];

for (const [name, { scene, camera }] of jobs) {
  const start = performance.now();
  const film = renderScene(scene, camera, observer, {
    width: size,
    height: size,
    samplesPerPixel: spp,
    maxDepth: 8,
    seed: 42,
  });
  const seconds = ((performance.now() - start) / 1000).toFixed(1);
  const path = `out/${name}.ppm`;
  writeFileSync(path, film.toPpm(EXPOSURE));
  console.log(`${path}  ${size}x${size} @ ${spp}spp  ${seconds}s`);
}
