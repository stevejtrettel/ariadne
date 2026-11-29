// The render loop: for each (pixel, sample), derive everything from the
// SampleKey — film jitter, wavelengths, and every path decision — trace, and
// splat the color contribution. This function is the whole CPU renderer; its
// per-sample body is also the exact contract the GPU raygen/film stages must
// reproduce.

import { HashProvider, RecordingProvider, SampleStream } from '../sampling';
import type { LightObservation, LightPathObserver } from './light-transcript';
import { LightTranscriptBuilder } from './light-transcript';
import type { PathRecord } from './path-data';
import {
  pathWavelengths,
  uniformDistribution,
  wavelengthPdfSum,
  xyzContribution,
  type CieObserver,
} from '../spectral';
import { PinholeCamera } from '../endpoints/camera';
import { Film } from './film';
import { tracePath } from './integrator';
import { traceLightPath } from './light-tracer';
import { TranscriptBuilder } from './transcript';
import type { PathObserver, PathTranscript } from './transcript';
import type { PinholeCameraSpec } from '../endpoints/camera';
import type { Scene } from './scene';

export interface RenderOptions {
  readonly width: number;
  readonly height: number;
  readonly samplesPerPixel: number;
  /** Maximum processed surface hits. NEE still runs at the final hit,
   * with full weight because no BSDF continuation will be traced. */
  readonly maxDepth: number;
  readonly seed: number;
}

/** Render one sample of one pixel into the film — the per-sample contract in
 * one place, shared by the batch renderer, the progressive browser page, and
 * (as a specification) the GPU raygen/film stages.
 *
 * The optional path observer is the microscope seam (design/07): when
 * present, the provider is wrapped in a RecordingProvider and every path
 * decision is reported as it is made. Absent, nothing changes (hash-gated). */
export function renderSample(
  scene: Scene,
  camera: PinholeCamera,
  observer: CieObserver,
  film: Film,
  px: number,
  py: number,
  sampleIndex: number,
  options: Pick<RenderOptions, 'width' | 'height' | 'maxDepth' | 'seed'>,
  pathObserver?: PathObserver,
): void {
  const key = {
    pixelX: px,
    pixelY: py,
    sampleIndex,
    seed: options.seed,
  };
  const provider = new HashProvider(key);
  const recording = pathObserver ? new RecordingProvider(provider) : null;
  const stream = new SampleStream(recording ?? provider);
  const [jx, jy] = stream.film();
  const wavelengthU = stream.wavelength();
  const lambdas = pathWavelengths(wavelengthU);
  const ray = camera.generateRay(px, py, options.width, options.height, [jx, jy]);
  // The spectral estimator's wavelength division (design/04): divide by
  // Σₖ p(λᵏ) through the distribution seam.
  const pdfSum = wavelengthPdfSum(uniformDistribution, wavelengthU);
  pathObserver?.sampleBegin?.(key, ray, lambdas, pdfSum);
  const radiance = tracePath(scene, ray, stream, lambdas, options.maxDepth, pathObserver);
  pathObserver?.sampleEnd?.(radiance, recording?.transcript ?? []);
  const weighted: [number, number, number, number] = [
    radiance[0] / pdfSum,
    radiance[1] / pdfSum,
    radiance[2] / pdfSum,
    radiance[3] / pdfSum,
  ];
  film.splat(px, py, xyzContribution(observer, lambdas, weighted));
}

/** The microscope's CPU side: trace one sample through `renderSample` (the
 * real per-sample contract, not a re-derivation) with a TranscriptBuilder
 * attached, and return the finished transcript. The film splat lands in a
 * scratch film and is discarded. */
export function transcribeSample(
  scene: Scene,
  camera: PinholeCamera,
  observer: CieObserver,
  px: number,
  py: number,
  sampleIndex: number,
  options: Pick<RenderOptions, 'width' | 'height' | 'maxDepth' | 'seed'>,
): PathTranscript {
  const builder = new TranscriptBuilder();
  const scratch = new Film(options.width, options.height);
  renderSample(scene, camera, observer, scratch, px, py, sampleIndex, options, builder);
  return builder.transcript;
}

export interface LightRenderOptions {
  readonly width: number;
  readonly height: number;
  /** Waves of light paths: one path per slot per wave, W·H per wave; each
   * completed wave is +1 spp everywhere (design/09, decisions 2–3). */
  readonly waves: number;
  readonly maxDepth: number;
  readonly seed: number;
}

/** Trace the light path of one slot of one wave and deposit its splats —
 * the light tracer's per-sample contract, mirroring `renderSample`. The
 * SampleKey is unchanged; (pixelX, pixelY) is reinterpreted as a slot index
 * over the same W×H grid (design/09, decision 2), so replay and seeds carry
 * over verbatim. */
export function renderLightSlot(
  scene: Scene,
  camera: PinholeCamera,
  observer: CieObserver,
  film: Film,
  slotX: number,
  slotY: number,
  wave: number,
  options: Pick<LightRenderOptions, 'width' | 'height' | 'maxDepth' | 'seed'>,
  lightObserver?: LightPathObserver,
): void {
  const key = {
    pixelX: slotX,
    pixelY: slotY,
    sampleIndex: wave,
    seed: options.seed,
  };
  const stream = new SampleStream(new HashProvider(key));
  const wavelengthU = stream.wavelength();
  const lambdas = pathWavelengths(wavelengthU);
  const pdfSum = wavelengthPdfSum(uniformDistribution, wavelengthU);
  // The microscope seam (design/07 amendment): with an observer, bundle the
  // identity and pdfSum the tracer does not otherwise hold; without one,
  // nothing is passed and the trace is arithmetically identical.
  const observation: LightObservation | undefined = lightObserver
    ? { hooks: lightObserver, identity: { family: 'light', key }, pdfSum }
    : undefined;
  const splats = traceLightPath(
    scene,
    camera,
    stream,
    lambdas,
    options.maxDepth,
    options.width,
    options.height,
    observation,
  );
  for (const splat of splats) {
    const weighted: [number, number, number, number] = [
      splat.value[0] / pdfSum,
      splat.value[1] / pdfSum,
      splat.value[2] / pdfSum,
      splat.value[3] / pdfSum,
    ];
    film.deposit(splat.pixelX, splat.pixelY, xyzContribution(observer, lambdas, weighted));
  }
}

export function renderLightScene(
  scene: Scene,
  cameraSpec: PinholeCameraSpec,
  observer: CieObserver,
  options: LightRenderOptions,
): Film {
  const camera = new PinholeCamera(cameraSpec);
  const film = new Film(options.width, options.height);
  for (let wave = 0; wave < options.waves; wave++) {
    for (let slotY = 0; slotY < options.height; slotY++) {
      for (let slotX = 0; slotX < options.width; slotX++) {
        renderLightSlot(scene, camera, observer, film, slotX, slotY, wave, options);
      }
    }
    film.tallyWave();
  }
  return film;
}

/** The light microscope's CPU side (design/07 amendment): trace one slot
 * through `renderLightSlot` (the real per-sample contract) with a
 * `LightTranscriptBuilder` attached, and return the finished light-family
 * record. The deposit lands in a scratch film and is discarded. */
export function transcribeLightSlot(
  scene: Scene,
  camera: PinholeCamera,
  observer: CieObserver,
  slotX: number,
  slotY: number,
  wave: number,
  options: Pick<LightRenderOptions, 'width' | 'height' | 'maxDepth' | 'seed'>,
): PathRecord {
  const builder = new LightTranscriptBuilder();
  const scratch = new Film(options.width, options.height);
  renderLightSlot(scene, camera, observer, scratch, slotX, slotY, wave, options, builder);
  return builder.record;
}

/** One splat that landed in the target neighborhood, with its bin-boundary
 * proximity — the bin-fork candidate's distinguishing statistic. */
export interface SplatHit {
  readonly slotX: number;
  readonly slotY: number;
  readonly wave: number;
  readonly fromVertex: number;
  readonly filmX: number;
  readonly filmY: number;
  readonly pixelX: number;
  readonly pixelY: number;
  /** Distance to the nearest integer pixel boundary — small ⇒ a splat whose
   * pixel could bin differently across the f32/f64 bridge. */
  readonly boundaryDist: number;
}

/** Replay one wave and list the slots whose camera splats land within
 * `radius` of (targetPx, targetPy), sorted by pixel-boundary proximity
 * ascending — the front of the list is the bin-fork candidate order
 * (design/07 amendment decision 4). A targeting aid, not an exploration
 * system. */
export function findSplattingSlots(
  scene: Scene,
  camera: PinholeCamera,
  observer: CieObserver,
  options: Pick<LightRenderOptions, 'width' | 'height' | 'maxDepth' | 'seed'>,
  targetPx: number,
  targetPy: number,
  wave: number,
  radius = 1,
): SplatHit[] {
  const hits: SplatHit[] = [];
  for (let slotY = 0; slotY < options.height; slotY++) {
    for (let slotX = 0; slotX < options.width; slotX++) {
      const record = transcribeLightSlot(scene, camera, observer, slotX, slotY, wave, options);
      for (const c of record.connections) {
        if (c.kind !== 'camera' || !c.valid) continue;
        if (Math.abs(c.pixelX - targetPx) > radius || Math.abs(c.pixelY - targetPy) > radius) {
          continue;
        }
        const fracX = c.filmX - Math.floor(c.filmX);
        const fracY = c.filmY - Math.floor(c.filmY);
        hits.push({
          slotX,
          slotY,
          wave,
          fromVertex: c.fromVertex,
          filmX: c.filmX,
          filmY: c.filmY,
          pixelX: c.pixelX,
          pixelY: c.pixelY,
          boundaryDist: Math.min(fracX, 1 - fracX, fracY, 1 - fracY),
        });
      }
    }
  }
  hits.sort((a, b) => a.boundaryDist - b.boundaryDist);
  return hits;
}

export function renderScene(
  scene: Scene,
  cameraSpec: PinholeCameraSpec,
  observer: CieObserver,
  options: RenderOptions,
): Film {
  const camera = new PinholeCamera(cameraSpec);
  const film = new Film(options.width, options.height);
  for (let py = 0; py < options.height; py++) {
    for (let px = 0; px < options.width; px++) {
      for (let s = 0; s < options.samplesPerPixel; s++) {
        renderSample(scene, camera, observer, film, px, py, s, options);
      }
    }
  }
  return film;
}
