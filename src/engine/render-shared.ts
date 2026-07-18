// Shared host plumbing for the R-ladder renderers: the assembled core
// snippet list, uniform packing, scene buffer upload, and film readback.

import samplingWgsl from '../sampling/sampling.wgsl?raw';
import spectralWgsl from '../spectral/spectral.wgsl?raw';
import geometryWgsl from '../geometry/geometry.wgsl?raw';
import propagatorWgsl from '../propagator/propagator.wgsl?raw';
import materialsWgsl from '../materials/materials.wgsl?raw';
import endpointsWgsl from '../endpoints/endpoints.wgsl?raw';
import sceneCommonWgsl from './scene-common.wgsl?raw';

import type { PinholeCameraSpec } from '../endpoints/camera';
import { cross, normalize } from '../geometry/vec';
import { pcg4d } from '../sampling';
import type { PackedScene } from './scene-pack';

/** The domain twins plus the shared scene layer, in assembly order. */
export const CORE_SNIPPETS: readonly string[] = [
  samplingWgsl,
  spectralWgsl,
  geometryWgsl,
  propagatorWgsl,
  materialsWgsl,
  endpointsWgsl,
  sceneCommonWgsl,
];

export interface RenderOptions {
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly maxDepth: number;
}

export const UNIFORM_BYTES = 96;

/** Pack the scene-common Uniforms struct. Per-batch fields (sample_base at
 * u32 word 18, sample_count at 19) are written by the caller per dispatch. */
export function buildUniformData(
  packed: PackedScene,
  camera: PinholeCameraSpec,
  options: RenderOptions,
): ArrayBuffer {
  const data = new ArrayBuffer(UNIFORM_BYTES);
  const f32 = new Float32Array(data);
  const u32 = new Uint32Array(data);
  const forward = normalize(camera.direction);
  const right = normalize(cross(forward, camera.up));
  const upOrtho = cross(right, forward);
  f32.set([camera.position.x, camera.position.y, camera.position.z, 0], 0);
  f32.set([forward.x, forward.y, forward.z, camera.focalLength], 4);
  f32.set([right.x, right.y, right.z, camera.filmWidth], 8);
  f32.set([upOrtho.x, upOrtho.y, upOrtho.z, camera.filmHeight], 12);
  u32[16] = options.width;
  u32[17] = options.height;
  u32[20] = pcg4d(options.seed, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35)[0]!;
  u32[21] = options.maxDepth;
  u32[22] = packed.primitiveCount;
  u32[23] = packed.lightIndex;
  return data;
}

export function createStorageWithData(
  device: GPUDevice,
  data: Float32Array,
  extraUsage: GPUBufferUsageFlags = 0,
): GPUBuffer {
  const buffer = device.createBuffer({
    size: Math.max(16, data.byteLength),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | extraUsage,
  });
  device.queue.writeBuffer(buffer, 0, data.buffer, data.byteOffset, data.byteLength);
  return buffer;
}

export interface SceneBuffers {
  readonly prims: GPUBuffer;
  readonly cie: GPUBuffer;
  readonly spectrum: GPUBuffer;
}

export function createSceneBuffers(device: GPUDevice, packed: PackedScene): SceneBuffers {
  return {
    prims: createStorageWithData(device, packed.primitives),
    cie: createStorageWithData(device, packed.cieData),
    spectrum: createStorageWithData(device, packed.spectrumData),
  };
}

/** Read a film buffer: (X, Y, Z, sampleCount) per pixel, row-major. */
export async function readFilmBuffer(
  device: GPUDevice,
  filmBuffer: GPUBuffer,
  pixelCount: number,
): Promise<Float32Array> {
  const byteLength = pixelCount * 16;
  const staging = device.createBuffer({
    size: byteLength,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyBufferToBuffer(filmBuffer, 0, staging, 0, byteLength);
  device.queue.submit([encoder.finish()]);
  await staging.mapAsync(GPUMapMode.READ);
  const data = new Float32Array(staging.getMappedRange().slice(0));
  staging.unmap();
  staging.destroy();
  return data;
}
