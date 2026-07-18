// The render loop: for each (pixel, sample), derive everything from the
// SampleKey — film jitter, wavelengths, and every path decision — trace, and
// splat the color contribution. This function is the whole CPU renderer; its
// per-sample body is also the exact contract the GPU raygen/film stages must
// reproduce.

import { HashProvider, RecordingProvider, SampleStream } from '../sampling';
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
import { TranscriptBuilder } from './transcript';
import type { PathObserver, PathTranscript } from './transcript';
import type { PinholeCameraSpec } from '../endpoints/camera';
import type { Scene } from './scene';

export interface RenderOptions {
  readonly width: number;
  readonly height: number;
  readonly samplesPerPixel: number;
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
