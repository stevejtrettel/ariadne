// The progressive browser page for the CPU reference: the same tracer the
// tests and render script run, time-sliced on the main thread so you can
// watch the estimate accumulate sample by sample. This page is the seed of
// the observability surface — the path microscope will live here.
//
// The data files are imported as raw strings (Vite `?raw`), which is why the
// scene builders take file contents rather than paths.

import cameraJson from '../../data/cornell-box/camera.json?raw';
import geometryJson from '../../data/cornell-box/geometry.json?raw';
import lightEmissionCsv from '../../data/cornell-box/light-emission.csv?raw';
import reflectanceCsv from '../../data/cornell-box/reflectance.csv?raw';
import cieCsv from '../../data/cie/CIE_xyz_1931_2deg.csv?raw';

import { PinholeCamera, type PinholeCameraSpec } from '../endpoints';
import { Film, buildBallOnPlane, buildCornellBox, renderSample, type Scene } from '../reference';
import { parseCieCsv } from '../spectral';

const SIZE = 256;
const MAX_DEPTH = 8;
const SEED = 42;
const BASE_EXPOSURE = 0.02; // maps the Cornell SPD into sRGB range; slider scales it
const SLICE_BUDGET_MS = 12; // per-frame work budget; the rest keeps the UI live

const data = {
  geometryJson,
  reflectanceCsv,
  lightEmissionCsv,
  cameraJson,
};
const observer = parseCieCsv(cieCsv);

const configs: Record<string, () => { scene: Scene; camera: PinholeCameraSpec }> = {
  cornell: () => buildCornellBox(data),
  'cornell-blocks': () => buildCornellBox(data, { spheres: false }),
  ball: () => buildBallOnPlane(data),
};

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const context = canvas.getContext('2d')!;
const imageData = context.createImageData(SIZE, SIZE);
const sceneSelect = document.querySelector<HTMLSelectElement>('#scene')!;
const pauseButton = document.querySelector<HTMLButtonElement>('#pause')!;
const restartButton = document.querySelector<HTMLButtonElement>('#restart')!;
const exposureSlider = document.querySelector<HTMLInputElement>('#exposure')!;
const status = document.querySelector<HTMLSpanElement>('#status')!;

let scene: Scene;
let camera: PinholeCamera;
let film: Film;
let sampleIndex = 0; // the pass currently being filled in
let cursor = 0; // next pixel of that pass, row-major
let paused = false;

function restart(): void {
  const built = configs[sceneSelect.value]!();
  scene = built.scene;
  camera = new PinholeCamera(built.camera);
  film = new Film(SIZE, SIZE);
  sampleIndex = 0;
  cursor = 0;
}

function exposure(): number {
  return BASE_EXPOSURE * Math.pow(10, Number(exposureSlider.value));
}

function present(): void {
  const rgb = film.toSrgbBytes(exposure());
  const rgba = imageData.data;
  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
    rgba[j] = rgb[i]!;
    rgba[j + 1] = rgb[i + 1]!;
    rgba[j + 2] = rgb[i + 2]!;
    rgba[j + 3] = 255;
  }
  context.putImageData(imageData, 0, 0);
}

function tick(): void {
  if (!paused) {
    const options = { width: SIZE, height: SIZE, maxDepth: MAX_DEPTH, seed: SEED };
    const deadline = performance.now() + SLICE_BUDGET_MS;
    while (performance.now() < deadline) {
      const px = cursor % SIZE;
      const py = Math.floor(cursor / SIZE);
      renderSample(scene, camera, observer, film, px, py, sampleIndex, options);
      cursor++;
      if (cursor === SIZE * SIZE) {
        cursor = 0;
        sampleIndex++;
      }
    }
    present();
    const passFraction = cursor / (SIZE * SIZE);
    status.textContent = `${(sampleIndex + passFraction).toFixed(2)} spp`;
  }
  requestAnimationFrame(tick);
}

sceneSelect.addEventListener('change', restart);
restartButton.addEventListener('click', restart);
pauseButton.addEventListener('click', () => {
  paused = !paused;
  pauseButton.textContent = paused ? 'Resume' : 'Pause';
});
exposureSlider.addEventListener('input', present);

restart();
requestAnimationFrame(tick);
