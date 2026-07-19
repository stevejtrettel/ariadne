// R0 host orchestration: upload the packed scene, dispatch megakernel
// batches, read the film back. Engine role throughout — this TypeScript
// exists because of how the machine works, not what the math says.

import megakernelWgsl from './r0-megakernel.wgsl?raw';

import type { PinholeCameraSpec } from '../endpoints/camera';
import type { Vec3 } from '../geometry/vec';
import type { PathTranscript } from '../reference/transcript';
import { assembleShader } from './assemble';
import type { DeviceContext } from './device';
import {
  CORE_SNIPPETS,
  UNIFORM_BYTES,
  buildUniformData,
  createSceneBuffers,
  createTraceBuffer,
  poisonTraceBuffer,
  readFilmBuffer,
  readTraceBuffer,
  setDebugTarget,
  type RenderOptions,
} from './render-shared';
import { decodeTrace } from './trace-layout';
import type { PackedScene } from './scene-pack';

export type { RenderOptions as R0Options } from './render-shared';

export class R0Renderer {
  private constructor(
    private readonly ctx: DeviceContext,
    private readonly pipeline: GPUComputePipeline,
    private readonly bindGroup0: GPUBindGroup,
    private readonly bindGroup1: GPUBindGroup,
    private readonly uniformBuffer: GPUBuffer,
    private readonly filmBuffer: GPUBuffer,
    private readonly traceBuffer: GPUBuffer,
    private readonly uniformData: ArrayBuffer,
    private readonly cameraPosition: Vec3,
    readonly options: RenderOptions,
  ) {}

  static create(
    ctx: DeviceContext,
    packed: PackedScene,
    camera: PinholeCameraSpec,
    options: RenderOptions,
  ): R0Renderer {
    const device = ctx.device;
    const module = device.createShaderModule({
      code: assembleShader([...CORE_SNIPPETS, megakernelWgsl]),
    });
    const pipeline = device.createComputePipeline({
      layout: 'auto',
      compute: { module, entryPoint: 'main' },
    });

    const uniformData = buildUniformData(packed, camera, options);
    const uniformBuffer = device.createBuffer({
      size: UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const scene = createSceneBuffers(device, packed);
    const filmBuffer = device.createBuffer({
      size: options.width * options.height * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    const traceBuffer = createTraceBuffer(device, options.maxDepth);

    const bindGroup0 = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: { buffer: scene.prims } },
        { binding: 2, resource: { buffer: filmBuffer } },
        { binding: 3, resource: { buffer: traceBuffer } },
      ],
    });
    const bindGroup1 = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(1),
      entries: [
        { binding: 0, resource: { buffer: scene.cie } },
        { binding: 1, resource: { buffer: scene.spectrum } },
      ],
    });

    return new R0Renderer(
      ctx,
      pipeline,
      bindGroup0,
      bindGroup1,
      uniformBuffer,
      filmBuffer,
      traceBuffer,
      uniformData,
      camera.position,
      options,
    );
  }

  /** The path microscope's GPU side (design/07): point the debug uniform at
   * one (pixel, sample), render that single sample over a poisoned trace
   * buffer, and decode the dump into the shared transcript type. */
  async traceSample(px: number, py: number, sampleIndex: number): Promise<PathTranscript> {
    setDebugTarget(this.uniformData, {
      pixelX: px,
      pixelY: py,
      sampleIndex,
      width: this.options.width,
    });
    poisonTraceBuffer(this.ctx.device, this.traceBuffer, this.options.maxDepth);
    this.renderBatch(sampleIndex, 1);
    const raw = await readTraceBuffer(this.ctx.device, this.traceBuffer, this.options.maxDepth);
    setDebugTarget(this.uniformData, null);
    return decodeTrace(raw, {
      key: { pixelX: px, pixelY: py, sampleIndex, seed: this.options.seed },
      cameraOrigin: this.cameraPosition,
      maxDepth: this.options.maxDepth,
    });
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
  readFilm(): Promise<Float32Array> {
    return readFilmBuffer(
      this.ctx.device,
      this.filmBuffer,
      this.options.width * this.options.height,
    );
  }
}
