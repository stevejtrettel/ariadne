// The twins page: the CPU reference (time-sliced on the main thread) and the
// R0 megakernel (batched dispatches), rendering the same scene from the same
// seed side by side — the replay bridge's first, crudest form: statistical
// image agreement, live. This page is the seed of the observability surface.
//
// ?compare=<size>,<spp> runs both sides to the target headlessly, prints
// agreement metrics and both images (data URLs) between sentinels, and
// closes — experiment 005's instrument.
//
// ?microscope=<px>,<py>,<sample|scan> (with &scene=, &engine=, &size=,
// &spp=) runs the path microscope headlessly (design/07): CPU and GPU
// transcripts of one path identity (or a whole pixel's samples), fork
// protocol applied, JSON between MICROSCOPE_JSON_BEGIN/END sentinels.
// Interactively: click a pixel on either canvas, or "Worst pixel".

import cameraJson from '../../../data/cornell-box/camera.json?raw';
import geometryJson from '../../../data/cornell-box/geometry.json?raw';
import lightEmissionCsv from '../../../data/cornell-box/light-emission.csv?raw';
import reflectanceCsv from '../../../data/cornell-box/reflectance.csv?raw';
import cieCsv from '../../../data/cie/CIE_xyz_1931_2deg.csv?raw';

import { PinholeCamera, type PinholeCameraSpec } from '../endpoints';
import { acquireDevice, type DeviceContext } from '../engine/device';
import { R0Renderer } from '../engine/r0';
import { WavefrontRenderer } from '../engine/wavefront';
import { LightWavefrontRenderer } from '../engine/light-wavefront';
import { packScene } from '../engine/scene-pack';
import {
  Film,
  buildBallOnPlane,
  buildCornellBox,
  renderLightSlot,
  renderSample,
  type Scene,
} from '../reference';
import { parseCieCsv, srgbEncode, xyzToLinearSrgb } from '../spectral';
import { LightMicroscope, Microscope, renderScanHtml, type EngineKind } from './microscope';

const params = new URLSearchParams(location.search);
const compareSpec = params.get('compare'); // "<size>,<spp>"
const microscopeSpec = params.get('microscope'); // "<px>,<py>,<sample|scan>"
const lightscopeSpec = params.get('lightscope'); // "<slotX>,<slotY>,<wave>"
const lightfindSpec = params.get('lightfind'); // "<px>,<py>,<wave>"
const lightdissectSpec = params.get('lightdissect'); // "<px>,<py>"
const SIZE = compareSpec ? Number(compareSpec.split(',')[0]) : 256;
const COMPARE_SPP = compareSpec ? Number(compareSpec.split(',')[1] ?? 32) : 0;
const MAX_DEPTH = 8;
const SEED = 42;
const BASE_EXPOSURE = 0.02;
const SLICE_BUDGET_MS = 12;
const GPU_BATCH_SPP = 4;

const data = { geometryJson, reflectanceCsv, lightEmissionCsv, cameraJson };
const observer = parseCieCsv(cieCsv);

const configs: Record<string, () => { scene: Scene; camera: PinholeCameraSpec }> = {
  cornell: () => buildCornellBox(data),
  'cornell-glass': () => buildCornellBox(data, { glass: true }),
  'cornell-blocks': () => buildCornellBox(data, { spheres: false }),
  ball: () => buildBallOnPlane(data),
};

const cpuCanvas = document.querySelector<HTMLCanvasElement>('#cpu-view')!;
const gpuCanvas = document.querySelector<HTMLCanvasElement>('#gpu-view')!;
const sceneSelect = document.querySelector<HTMLSelectElement>('#scene')!;
const engineSelect = document.querySelector<HTMLSelectElement>('#engine')!;
const pauseButton = document.querySelector<HTMLButtonElement>('#pause')!;
const restartButton = document.querySelector<HTMLButtonElement>('#restart')!;
const exposureSlider = document.querySelector<HTMLInputElement>('#exposure')!;
const cpuStatus = document.querySelector<HTMLSpanElement>('#cpu-status')!;
const gpuStatus = document.querySelector<HTMLSpanElement>('#gpu-status')!;
const compareEl = document.querySelector<HTMLDivElement>('#compare')!;

for (const canvas of [cpuCanvas, gpuCanvas]) {
  canvas.width = SIZE;
  canvas.height = SIZE;
}
const cpuContext = cpuCanvas.getContext('2d')!;
const gpuContext = gpuCanvas.getContext('2d')!;
const cpuImage = cpuContext.createImageData(SIZE, SIZE);
const gpuImage = gpuContext.createImageData(SIZE, SIZE);

let scene: Scene;
let camera: PinholeCamera;
let film: Film;
let cpuSampleIndex = 0;
let cpuCursor = 0;
let paused = false;

let gpuCtx: DeviceContext | null = null;
let gpu: R0Renderer | WavefrontRenderer | LightWavefrontRenderer | null = null;

/** Light mode (design/09): both sides trace from the emitter — the CPU per
 * slot per wave, the GPU as the light wavefront. Same twin bridge, second
 * occupant. */
function lightMode(): boolean {
  return engineSelect.value === 'light';
}
let gpuSpp = 0;
let gpuFilm: Float32Array | null = null;
let gpuReadPending = false;

function exposure(): number {
  return BASE_EXPOSURE * Math.pow(10, Number(exposureSlider.value));
}

function restart(): void {
  const built = configs[sceneSelect.value]!();
  scene = built.scene;
  camera = new PinholeCamera(built.camera);
  film = new Film(SIZE, SIZE);
  cpuSampleIndex = 0;
  cpuCursor = 0;
  gpuSpp = 0;
  gpuFilm = null;
  scope = null; // microscope follows the scene/engine selection
  if (gpuCtx) {
    const engineOptions = { width: SIZE, height: SIZE, seed: SEED, maxDepth: MAX_DEPTH };
    const packed = packScene(scene, observer);
    const engine = engineSelect.value;
    gpu =
      engine === 'light'
        ? LightWavefrontRenderer.create(gpuCtx, packed, built.camera, engineOptions)
        : engine === 'r0'
          ? R0Renderer.create(gpuCtx, packed, built.camera, engineOptions)
          : WavefrontRenderer.create(
              gpuCtx,
              packed,
              built.camera,
              engineOptions,
              engine === 'r1' ? 'r1' : 'r2',
              'aos',
            );
  }
}

function paintXyz(
  image: ImageData,
  context: CanvasRenderingContext2D,
  xyzAt: (i: number) => [number, number, number],
): void {
  const scale = exposure();
  const rgba = image.data;
  for (let i = 0; i < SIZE * SIZE; i++) {
    const [r, g, b] = xyzToLinearSrgb(xyzAt(i));
    rgba[i * 4] = Math.round(srgbEncode(r * scale) * 255);
    rgba[i * 4 + 1] = Math.round(srgbEncode(g * scale) * 255);
    rgba[i * 4 + 2] = Math.round(srgbEncode(b * scale) * 255);
    rgba[i * 4 + 3] = 255;
  }
  context.putImageData(image, 0, 0);
}

function presentCpu(): void {
  paintXyz(cpuImage, cpuContext, (i) => film.pixelXyz(i % SIZE, Math.floor(i / SIZE)));
}

function presentGpu(): void {
  const data_ = gpuFilm;
  if (!data_) return;
  paintXyz(gpuImage, gpuContext, (i) => {
    const n = Math.max(1, data_[i * 4 + 3]!);
    return [data_[i * 4]! / n, data_[i * 4 + 1]! / n, data_[i * 4 + 2]! / n];
  });
}

/** Agreement metrics between the two current mean images (same seed → same
 * paths → differences are f32 arithmetic plus any threshold divergence, not
 * Monte Carlo noise — the crude bridge). */
function compareMetrics(): Record<string, number> | null {
  const data_ = gpuFilm;
  if (!data_ || cpuSampleIndex === 0 || gpuSpp === 0) return null;
  let sumYc = 0;
  let sumYg = 0;
  for (let i = 0; i < SIZE * SIZE; i++) {
    sumYc += film.pixelXyz(i % SIZE, Math.floor(i / SIZE))[1];
    sumYg += data_[i * 4 + 1]! / Math.max(1, data_[i * 4 + 3]!);
  }
  const meanYc = sumYc / (SIZE * SIZE);
  let sumRel = 0;
  let maxRel = 0;
  let maxRelPixel = 0;
  let darkPixels = 0;
  let litPixels = 0;
  for (let i = 0; i < SIZE * SIZE; i++) {
    const yc = film.pixelXyz(i % SIZE, Math.floor(i / SIZE))[1];
    const yg = data_[i * 4 + 1]! / Math.max(1, data_[i * 4 + 3]!);
    const rel = Math.abs(yc - yg) / Math.max(yc, 0.01 * meanYc);
    sumRel += rel;
    if (rel > maxRel) {
      maxRel = rel;
      maxRelPixel = i;
    }
    if (yc > 0.1 * meanYc) {
      litPixels++;
      if (yg < 0.5 * yc) darkPixels++; // acne indicator: GPU-only darkening
    }
  }
  return {
    cpuSpp: cpuSampleIndex,
    gpuSpp,
    meanYRatio: sumYg / sumYc,
    meanPixelRel: sumRel / (SIZE * SIZE),
    maxPixelRel: maxRel,
    // The microscope's natural first target (design/07).
    maxRelPx: maxRelPixel % SIZE,
    maxRelPy: Math.floor(maxRelPixel / SIZE),
    darkFraction: darkPixels / Math.max(1, litPixels),
  };
}

function showCompare(): void {
  const metrics = compareMetrics();
  if (!metrics) return;
  compareEl.textContent =
    `agreement @ cpu ${metrics.cpuSpp} spp vs gpu ${metrics.gpuSpp} spp:  ` +
    `meanY ratio ${metrics.meanYRatio!.toFixed(5)}  mean|Δ|rel ${metrics.meanPixelRel!.toExponential(2)}  ` +
    `max|Δ|rel ${metrics.maxPixelRel!.toExponential(2)}  dark-pixel fraction ${metrics.darkFraction!.toExponential(2)}`;
}

function gpuTick(): void {
  if (!gpu || paused) return;
  if (gpu instanceof R0Renderer) {
    gpu.renderBatch(gpuSpp, GPU_BATCH_SPP);
    gpuSpp += GPU_BATCH_SPP;
  } else {
    for (let i = 0; i < GPU_BATCH_SPP; i++) gpu.renderWave(gpuSpp + i);
    gpuSpp += GPU_BATCH_SPP;
  }
  if (!gpuReadPending) {
    gpuReadPending = true;
    void gpu.readFilm().then((data_) => {
      gpuFilm = data_;
      gpuReadPending = false;
      presentGpu();
      gpuStatus.textContent = `${gpuSpp} spp`;
      showCompare();
    });
  }
}

function cpuTick(): void {
  if (!paused) {
    const options = { width: SIZE, height: SIZE, maxDepth: MAX_DEPTH, seed: SEED };
    const deadline = performance.now() + SLICE_BUDGET_MS;
    while (performance.now() < deadline) {
      const px = cpuCursor % SIZE;
      const py = Math.floor(cpuCursor / SIZE);
      if (lightMode()) {
        renderLightSlot(scene, camera, observer, film, px, py, cpuSampleIndex, options);
      } else {
        renderSample(scene, camera, observer, film, px, py, cpuSampleIndex, options);
      }
      cpuCursor++;
      if (cpuCursor === SIZE * SIZE) {
        cpuCursor = 0;
        cpuSampleIndex++;
        // One completed light wave = +1 spp everywhere (design/09).
        if (lightMode()) film.tallyWave();
      }
    }
    presentCpu();
    cpuStatus.textContent = `${(cpuSampleIndex + cpuCursor / (SIZE * SIZE)).toFixed(2)} spp`;
  }
  requestAnimationFrame(cpuTick);
}

async function initGpu(): Promise<void> {
  try {
    gpuCtx = await acquireDevice();
    gpuStatus.textContent = `${gpuCtx.report.vendor} ${gpuCtx.report.architecture}`;
  } catch (error) {
    gpuStatus.textContent = `WebGPU unavailable: ${String(error)}`;
    return;
  }
  restart(); // rebuild with the GPU side attached
  if (!compareSpec) setInterval(gpuTick, 30);
}

async function runCompare(): Promise<void> {
  await initGpu();
  if (!gpu) {
    console.log('COMPARE_JSON_BEGIN');
    console.log(JSON.stringify({ error: 'WebGPU unavailable' }));
    console.log('COMPARE_JSON_END');
    window.close();
    return;
  }
  // GPU to target spp.
  while (gpuSpp < COMPARE_SPP) {
    if (gpu instanceof R0Renderer) gpu.renderBatch(gpuSpp, GPU_BATCH_SPP);
    else for (let i = 0; i < GPU_BATCH_SPP; i++) gpu.renderWave(gpuSpp + i);
    gpuSpp += GPU_BATCH_SPP;
  }
  gpuFilm = await gpu.readFilm();
  // Light mode: the GPU-determinism gate from experiment 009 (fixed-point
  // film ⇒ the whole wave sequence must be bit-reproducible): rebuild the
  // renderer, re-run the identical waves, compare the film bytewise.
  let gpuDeterministic: boolean | undefined;
  if (lightMode() && gpuCtx) {
    const built = configs[sceneSelect.value]!();
    const second = LightWavefrontRenderer.create(
      gpuCtx,
      packScene(built.scene, observer),
      built.camera,
      {
        width: SIZE,
        height: SIZE,
        seed: SEED,
        maxDepth: MAX_DEPTH,
      },
    );
    for (let wave = 0; wave < COMPARE_SPP; wave++) second.renderWave(wave);
    const secondFilm = await second.readFilm();
    gpuDeterministic = gpuFilm.length === secondFilm.length;
    const a = new Uint32Array(gpuFilm.buffer);
    const b = new Uint32Array(secondFilm.buffer);
    for (let i = 0; gpuDeterministic && i < a.length; i++) {
      if (a[i] !== b[i]) gpuDeterministic = false;
    }
  }
  // CPU to target spp, synchronously.
  const options = { width: SIZE, height: SIZE, maxDepth: MAX_DEPTH, seed: SEED };
  for (let s = 0; s < COMPARE_SPP; s++) {
    for (let py = 0; py < SIZE; py++) {
      for (let px = 0; px < SIZE; px++) {
        if (lightMode()) renderLightSlot(scene, camera, observer, film, px, py, s, options);
        else renderSample(scene, camera, observer, film, px, py, s, options);
      }
    }
    if (lightMode()) film.tallyWave();
    cpuSampleIndex = s + 1;
  }
  presentCpu();
  presentGpu();
  showCompare();
  console.log('COMPARE_JSON_BEGIN');
  console.log(
    JSON.stringify({
      scene: sceneSelect.value,
      size: SIZE,
      mode: lightMode() ? 'light' : 'camera',
      ...(gpuDeterministic === undefined ? {} : { gpuDeterministic }),
      ...compareMetrics(),
    }),
  );
  console.log('COMPARE_JSON_END');
  logChunked('CPU_IMAGE', cpuCanvas.toDataURL('image/png'));
  logChunked('GPU_IMAGE', gpuCanvas.toDataURL('image/png'));
  window.close();
}

function logChunked(label: string, text: string): void {
  console.log(`${label}_BEGIN`);
  for (let i = 0; i < text.length; i += 4000) console.log(text.slice(i, i + 4000));
  console.log(`${label}_END`);
}

// --- Path microscope (design/07) ---

let scope: Microscope | null = null;

function scopeEngine(): EngineKind {
  const value = engineSelect.value;
  return value === 'r0' || value === 'r2' ? value : 'r1';
}

function getScope(): Microscope | null {
  if (!gpuCtx) return null;
  if (!scope) {
    const built = configs[sceneSelect.value]!();
    scope = new Microscope(gpuCtx, built.scene, built.camera, observer, scopeEngine(), {
      width: SIZE,
      height: SIZE,
      seed: SEED,
      maxDepth: MAX_DEPTH,
    });
  }
  return scope;
}

const SCAN_SPP = 8;

async function inspectPixel(px: number, py: number): Promise<void> {
  const panel = document.querySelector<HTMLDivElement>('#microscope');
  const microscope = getScope();
  if (!panel || !microscope) return;
  panel.innerHTML = `<div class="scope-head">scanning (${px}, ${py}) × ${SCAN_SPP} samples…</div>`;
  const scan = await microscope.scan(px, py, SCAN_SPP);
  panel.innerHTML = renderScanHtml(scan);
}

/** argmax pixel of CPU-vs-GPU relative luminance difference — the natural
 * first dissection target. */
function worstPixel(): [number, number] | null {
  const data_ = gpuFilm;
  if (!data_ || cpuSampleIndex === 0) return null;
  let best: [number, number] = [0, 0];
  let bestRel = -1;
  let sumYc = 0;
  for (let i = 0; i < SIZE * SIZE; i++) {
    sumYc += film.pixelXyz(i % SIZE, Math.floor(i / SIZE))[1];
  }
  const meanYc = sumYc / (SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const yc = film.pixelXyz(i % SIZE, Math.floor(i / SIZE))[1];
    const yg = data_[i * 4 + 1]! / Math.max(1, data_[i * 4 + 3]!);
    const rel = Math.abs(yc - yg) / Math.max(yc, 0.01 * meanYc);
    if (rel > bestRel) {
      bestRel = rel;
      best = [i % SIZE, Math.floor(i / SIZE)];
    }
  }
  return best;
}

/** Headless microscope: dedicated scene/engine/size from the query string,
 * transcripts + fork report as JSON between sentinels. */
async function runMicroscope(spec: string): Promise<void> {
  const emit = (payload: unknown): void => {
    logChunked('MICROSCOPE_JSON', JSON.stringify(payload));
    window.close();
  };
  const [pxRaw, pyRaw, mode] = spec.split(',');
  const px = Number(pxRaw);
  const py = Number(pyRaw);
  const engine = ((): EngineKind => {
    const value = params.get('engine');
    return value === 'r0' || value === 'r2' ? value : 'r1';
  })();
  const size = Number(params.get('size') ?? 96);
  const spp = Number(params.get('spp') ?? 8);
  const sceneKey = params.get('scene') ?? 'cornell';
  const build = configs[sceneKey];
  if (!build || !Number.isInteger(px) || !Number.isInteger(py) || mode === undefined) {
    emit({ error: `bad microscope request: ${spec} scene=${sceneKey}` });
    return;
  }
  try {
    const ctx = await acquireDevice();
    const built = build();
    const microscope = new Microscope(ctx, built.scene, built.camera, observer, engine, {
      width: size,
      height: size,
      seed: SEED,
      maxDepth: MAX_DEPTH,
    });
    const payload =
      mode === 'scan'
        ? await microscope.scan(px, py, spp)
        : await microscope.inspect(px, py, Number(mode));
    emit({ scene: sceneKey, size, seed: SEED, maxDepth: MAX_DEPTH, ...payload });
  } catch (error) {
    emit({ error: String(error instanceof Error ? (error.stack ?? error.message) : error) });
  }
}

/** Headless light microscope (design/07 amendment): transcribe one slot on
 * both sides and run the light fork protocol. JSON between sentinels. */
async function runLightscope(spec: string): Promise<void> {
  const emit = (payload: unknown): void => {
    logChunked('LIGHTSCOPE_JSON', JSON.stringify(payload));
    window.close();
  };
  const [sxRaw, syRaw, waveRaw] = spec.split(',');
  const slotX = Number(sxRaw);
  const slotY = Number(syRaw);
  const wave = Number(waveRaw ?? 0);
  const size = Number(params.get('size') ?? 96);
  const sceneKey = params.get('scene') ?? 'cornell-blocks';
  const build = configs[sceneKey];
  if (!build || !Number.isInteger(slotX) || !Number.isInteger(slotY)) {
    emit({ error: `bad lightscope request: ${spec} scene=${sceneKey}` });
    return;
  }
  try {
    const ctx = await acquireDevice();
    const built = build();
    const scope = new LightMicroscope(ctx, built.scene, built.camera, observer, {
      width: size,
      height: size,
      seed: SEED,
      maxDepth: MAX_DEPTH,
    });
    const result = await scope.inspectSlot(slotX, slotY, wave);
    emit({ scene: sceneKey, size, seed: SEED, maxDepth: MAX_DEPTH, ...result });
  } catch (error) {
    emit({ error: String(error instanceof Error ? (error.stack ?? error.message) : error) });
  }
}

/** Headless bin-fork targeting aid (design/07 amendment): the slots whose
 * splats land near a target pixel, sorted by boundary proximity. */
async function runLightfind(spec: string): Promise<void> {
  const emit = (payload: unknown): void => {
    logChunked('LIGHTFIND_JSON', JSON.stringify(payload));
    window.close();
  };
  const [pxRaw, pyRaw, waveRaw] = spec.split(',');
  const px = Number(pxRaw);
  const py = Number(pyRaw);
  const wave = Number(waveRaw ?? 0);
  const size = Number(params.get('size') ?? 96);
  const radius = Number(params.get('radius') ?? 1);
  const sceneKey = params.get('scene') ?? 'cornell-blocks';
  const build = configs[sceneKey];
  if (!build || !Number.isInteger(px) || !Number.isInteger(py)) {
    emit({ error: `bad lightfind request: ${spec} scene=${sceneKey}` });
    return;
  }
  try {
    const ctx = await acquireDevice();
    const built = build();
    const scope = new LightMicroscope(ctx, built.scene, built.camera, observer, {
      width: size,
      height: size,
      seed: SEED,
      maxDepth: MAX_DEPTH,
    });
    const hits = scope.find(px, py, wave, radius);
    // Cap the payload — the interesting candidates are at the front (nearest
    // a pixel boundary).
    emit({
      scene: sceneKey,
      size,
      target: [px, py],
      wave,
      radius,
      count: hits.length,
      hits: hits.slice(0, 40),
    });
  } catch (error) {
    emit({ error: String(error instanceof Error ? (error.stack ?? error.message) : error) });
  }
}

/** Headless dissection (design/07 amendment acceptance): gather the
 * boundary-tightest splat candidates for a target pixel across waves, GPU-
 * trace each, and report the connection anomalies — the attributed→observed
 * upgrade of experiment 009 part C's bin-fork class. */
async function runLightdissect(spec: string): Promise<void> {
  const emit = (payload: unknown): void => {
    logChunked('LIGHTDISSECT_JSON', JSON.stringify(payload));
    window.close();
  };
  const [pxRaw, pyRaw] = spec.split(',');
  const px = Number(pxRaw);
  const py = Number(pyRaw);
  const size = Number(params.get('size') ?? 128);
  const waves = Number(params.get('waves') ?? 16);
  const radius = Number(params.get('radius') ?? 2);
  const topK = Number(params.get('topk') ?? 40);
  const sceneKey = params.get('scene') ?? 'cornell-blocks';
  const build = configs[sceneKey];
  if (!build || !Number.isInteger(px) || !Number.isInteger(py)) {
    emit({ error: `bad lightdissect request: ${spec} scene=${sceneKey}` });
    return;
  }
  try {
    const ctx = await acquireDevice();
    const built = build();
    const scope = new LightMicroscope(ctx, built.scene, built.camera, observer, {
      width: size,
      height: size,
      seed: SEED,
      maxDepth: MAX_DEPTH,
    });
    const result = await scope.dissectPixel(px, py, waves, radius, topK);
    emit({ scene: sceneKey, size, waves, radius, topK, target: [px, py], ...result });
  } catch (error) {
    emit({ error: String(error instanceof Error ? (error.stack ?? error.message) : error) });
  }
}

sceneSelect.addEventListener('change', restart);
engineSelect.addEventListener('change', restart);
restartButton.addEventListener('click', restart);
pauseButton.addEventListener('click', () => {
  paused = !paused;
  pauseButton.textContent = paused ? 'Resume' : 'Pause';
});
exposureSlider.addEventListener('input', () => {
  presentCpu();
  presentGpu();
});
for (const canvas of [cpuCanvas, gpuCanvas]) {
  canvas.addEventListener('click', (event) => {
    const rect = canvas.getBoundingClientRect();
    const px = Math.min(SIZE - 1, Math.floor(((event.clientX - rect.left) / rect.width) * SIZE));
    const py = Math.min(SIZE - 1, Math.floor(((event.clientY - rect.top) / rect.height) * SIZE));
    void inspectPixel(px, py);
  });
}
document.querySelector<HTMLButtonElement>('#worst')?.addEventListener('click', () => {
  const target = worstPixel();
  if (target) void inspectPixel(target[0], target[1]);
});

restart();
if (compareSpec) {
  const requested = params.get('scene');
  if (requested && configs[requested]) sceneSelect.value = requested;
  const engineParam = params.get('engine');
  if (
    engineParam === 'r0' ||
    engineParam === 'r1' ||
    engineParam === 'r2' ||
    engineParam === 'light'
  ) {
    engineSelect.value = engineParam;
  }
  restart();
  void runCompare();
} else if (microscopeSpec) {
  void runMicroscope(microscopeSpec);
} else if (lightscopeSpec) {
  void runLightscope(lightscopeSpec);
} else if (lightfindSpec) {
  void runLightfind(lightfindSpec);
} else if (lightdissectSpec) {
  void runLightdissect(lightdissectSpec);
} else {
  requestAnimationFrame(cpuTick);
  void initGpu();
}
