// R0 host orchestration: upload the packed scene, dispatch megakernel
// batches, read the film back. Engine role throughout — this TypeScript
// exists because of how the machine works, not what the math says.

import samplingWgsl from '../sampling/sampling.wgsl?raw';
import spectralWgsl from '../spectral/spectral.wgsl?raw';
import geometryWgsl from '../geometry/geometry.wgsl?raw';
import propagatorWgsl from '../propagator/propagator.wgsl?raw';
import materialsWgsl from '../materials/materials.wgsl?raw';
import endpointsWgsl from '../endpoints/endpoints.wgsl?raw';
import megakernelWgsl from './r0-megakernel.wgsl?raw';

import type { PinholeCameraSpec } from '../endpoints/camera';
import { cross, normalize } from '../geometry/vec';
import { pcg4d } from '../sampling';
import { assembleShader } from './assemble';
import type { DeviceContext } from './device';
import type { PackedScene } from './scene-pack';

export interface R0Options {
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly maxDepth: number;
}

const UNIFORM_BYTES = 96;

export class R0Renderer {
  private constructor(
    private readonly ctx: DeviceContext,
    private readonly pipeline: GPUComputePipeline,
    private readonly bindGroup0: GPUBindGroup,
    private readonly bindGroup1: GPUBindGroup,
    private readonly uniformBuffer: GPUBuffer,
    private readonly filmBuffer: GPUBuffer,
    private readonly uniformData: ArrayBuffer,
    readonly options: R0Options,
  ) {}

  static create(
    ctx: DeviceContext,
    packed: PackedScene,
    camera: PinholeCameraSpec,
    options: R0Options,
  ): R0Renderer {
    const device = ctx.device;
    const module = device.createShaderModule({
      code: assembleShader([
        samplingWgsl,
        spectralWgsl,
        geometryWgsl,
        propagatorWgsl,
        materialsWgsl,
        endpointsWgsl,
        megakernelWgsl,
      ]),
    });
    const pipeline = device.createComputePipeline({
      layout: 'auto',
      compute: { module, entryPoint: 'main' },
    });

    // Static uniform fields (camera basis exactly as PinholeCamera derives it;
    // per-batch fields written by renderBatch).
    const uniformData = new ArrayBuffer(UNIFORM_BYTES);
    const f32 = new Float32Array(uniformData);
    const u32 = new Uint32Array(uniformData);
    const forward = normalize(camera.direction);
    const right = normalize(cross(forward, camera.up));
    const upOrtho = cross(right, forward);
    f32.set([camera.position.x, camera.position.y, camera.position.z, 0], 0);
    f32.set([forward.x, forward.y, forward.z, camera.focalLength], 4);
    f32.set([right.x, right.y, right.z, camera.filmWidth], 8);
    f32.set([upOrtho.x, upOrtho.y, upOrtho.z, camera.filmHeight], 12);
    u32[16] = options.width;
    u32[17] = options.height;
    // u32[18] = sample_base, u32[19] = sample_count — per batch.
    u32[20] = pcg4d(options.seed, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35)[0];
    u32[21] = options.maxDepth;
    u32[22] = packed.primitiveCount;
    u32[23] = packed.lightIndex;

    const uniformBuffer = device.createBuffer({
      size: UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const makeStorage = (data: Float32Array): GPUBuffer => {
      const buffer = device.createBuffer({
        size: Math.max(16, data.byteLength),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(buffer, 0, data.buffer, data.byteOffset, data.byteLength);
      return buffer;
    };
    const primsBuffer = makeStorage(packed.primitives);
    const cieBuffer = makeStorage(packed.cieData);
    const spectrumBuffer = makeStorage(packed.spectrumData);
    const filmBuffer = device.createBuffer({
      size: options.width * options.height * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });

    const bindGroup0 = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: { buffer: primsBuffer } },
        { binding: 2, resource: { buffer: filmBuffer } },
      ],
    });
    const bindGroup1 = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(1),
      entries: [
        { binding: 0, resource: { buffer: cieBuffer } },
        { binding: 1, resource: { buffer: spectrumBuffer } },
      ],
    });

    return new R0Renderer(
      ctx,
      pipeline,
      bindGroup0,
      bindGroup1,
      uniformBuffer,
      filmBuffer,
      uniformData,
      options,
    );
  }

  /** Accumulate `sampleCount` samples per pixel starting at `sampleBase`. */
  renderBatch(sampleBase: number, sampleCount: number): void {
    const u32 = new Uint32Array(this.uniformData);
    u32[18] = sampleBase;
    u32[19] = sampleCount;
    this.ctx.device.queue.writeBuffer(this.uniformBuffer, 0, this.uniformData);
    const encoder = this.ctx.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup0);
    pass.setBindGroup(1, this.bindGroup1);
    pass.dispatchWorkgroups(Math.ceil(this.options.width / 8), Math.ceil(this.options.height / 8));
    pass.end();
    this.ctx.device.queue.submit([encoder.finish()]);
  }

  /** Read the film: (X, Y, Z, sampleCount) per pixel, row-major. */
  async readFilm(): Promise<Float32Array> {
    const byteLength = this.options.width * this.options.height * 16;
    const staging = this.ctx.device.createBuffer({
      size: byteLength,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const encoder = this.ctx.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.filmBuffer, 0, staging, 0, byteLength);
    this.ctx.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const data = new Float32Array(staging.getMappedRange().slice(0));
    staging.unmap();
    staging.destroy();
    return data;
  }
}
