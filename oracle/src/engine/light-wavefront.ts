// Host orchestration for the light wavefront (design/09, decision 6): the
// R1-shape light tracer — emission raygen → fused bounce kernel per depth →
// per-wave splat resolve, whole wave in one encoder, sizes resolved
// device-side (the P3 idiom, exactly as wavefront.ts). The film splat plane
// is the P7-chosen fixed-point idiom (experiment 009 part B); resolve
// drains it into the float film once per wave, which also bounds overflow.

import pathRecordWgsl from './path-record.wgsl?raw';
import lightWgsl from './light-wavefront.wgsl?raw';
import lightTraceWgsl from './light-trace.wgsl?raw';
import setupWgsl from './setup.wgsl?raw';

import type { PinholeCameraSpec } from '../endpoints/camera';
import type { PathRecord } from '../reference/path-data';
import { assembleShader } from './assemble';
import type { DeviceContext } from './device';
import {
  decodeLightTrace,
  emitLightTraceLayoutWgsl,
  lightTraceBufferBytes,
  poisonLightTraceData,
} from './light-trace-layout';
import { PATH_RECORD, emitRecordWgsl, queueStreamBytes } from './record-layout';
import {
  CORE_SNIPPETS,
  UNIFORM_BYTES,
  buildUniformData,
  createSceneBuffers,
  readFilmBuffer,
  setDebugTarget,
  type RenderOptions,
} from './render-shared';
import type { PackedScene } from './scene-pack';

interface Queue {
  readonly data: GPUBuffer;
  readonly count: GPUBuffer;
}

const STORAGE_RO: GPUBufferBindingLayout = { type: 'read-only-storage' };
const STORAGE_RW: GPUBufferBindingLayout = { type: 'storage' };

export class LightWavefrontRenderer {
  private constructor(
    private readonly ctx: DeviceContext,
    private readonly options: RenderOptions,
    private readonly uniformBuffer: GPUBuffer,
    private readonly uniformData: ArrayBuffer,
    private readonly filmBuffer: GPUBuffer,
    private readonly queues: readonly [Queue, Queue],
    private readonly argsBuffer: GPUBuffer,
    private readonly traceBuffer: GPUBuffer,
    private readonly pipelines: Record<string, GPUComputePipeline>,
    private readonly renderGroups: { bg0: GPUBindGroup; bg1: GPUBindGroup },
    private readonly queueGroups: Map<string, GPUBindGroup>,
    private readonly setupGroups: Map<string, GPUBindGroup>,
  ) {}

  static create(
    ctx: DeviceContext,
    packed: PackedScene,
    camera: PinholeCameraSpec,
    options: RenderOptions,
  ): LightWavefrontRenderer {
    const device = ctx.device;
    const capacity = options.width * options.height;

    // --- Buffers. One light path per slot per wave: queue capacity = slots.
    const makeQueue = (): Queue => ({
      data: device.createBuffer({
        size: queueStreamBytes(PATH_RECORD, 'aos', capacity)[0]!,
        usage: GPUBufferUsage.STORAGE,
      }),
      count: device.createBuffer({
        size: 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      }),
    });
    const queues: [Queue, Queue] = [makeQueue(), makeQueue()];
    const argsBuffer = device.createBuffer({
      size: 12,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT,
    });
    const uniformData = buildUniformData(packed, camera, options);
    const uniformBuffer = device.createBuffer({
      size: UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const scene = createSceneBuffers(device, packed);
    const filmBuffer = device.createBuffer({
      size: capacity * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    // The light-microscope trace buffer (design/07 amendment): the light
    // layout, distinct from the camera one; written guarded, read by
    // traceSlot.
    const traceBuffer = device.createBuffer({
      size: lightTraceBufferBytes(options.maxDepth),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    // The contended splat plane: 3 quanta accumulators per pixel, zeroed at
    // creation and re-zeroed by every resolve.
    const splatBuffer = device.createBuffer({
      size: capacity * 3 * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    // --- Explicit layouts (the wavefront.ts discipline).
    const compute = GPUShaderStage.COMPUTE;
    const bgl0 = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: compute, buffer: { type: 'uniform' } },
        { binding: 1, visibility: compute, buffer: STORAGE_RO },
        { binding: 2, visibility: compute, buffer: STORAGE_RW },
        { binding: 3, visibility: compute, buffer: STORAGE_RW },
        { binding: 4, visibility: compute, buffer: STORAGE_RW },
      ],
    });
    const bgl1 = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: compute, buffer: STORAGE_RO },
        { binding: 1, visibility: compute, buffer: STORAGE_RO },
      ],
    });
    const bgl2 = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: compute, buffer: STORAGE_RO },
        { binding: 2, visibility: compute, buffer: STORAGE_RW },
        { binding: 4, visibility: compute, buffer: STORAGE_RO },
        { binding: 5, visibility: compute, buffer: STORAGE_RW },
      ],
    });
    const renderLayout = device.createPipelineLayout({ bindGroupLayouts: [bgl0, bgl1, bgl2] });
    const setupBgl = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: compute, buffer: STORAGE_RO },
        { binding: 1, visibility: compute, buffer: STORAGE_RW },
        { binding: 2, visibility: compute, buffer: STORAGE_RW },
      ],
    });
    const setupLayout = device.createPipelineLayout({ bindGroupLayouts: [setupBgl] });

    // --- Pipelines.
    const renderModule = device.createShaderModule({
      code: assembleShader([
        ...CORE_SNIPPETS,
        emitRecordWgsl(PATH_RECORD, 'aos'),
        pathRecordWgsl,
        emitLightTraceLayoutWgsl(),
        lightTraceWgsl,
        lightWgsl,
      ]),
    });
    const setupModule = device.createShaderModule({ code: setupWgsl });
    const makePipeline = (entryPoint: string): GPUComputePipeline =>
      device.createComputePipeline({
        layout: renderLayout,
        compute: { module: renderModule, entryPoint },
      });
    const pipelines: Record<string, GPUComputePipeline> = {
      raygen: makePipeline('light_raygen_main'),
      bounce: makePipeline('light_bounce_main'),
      resolve: makePipeline('resolve_splats'),
      setup: device.createComputePipeline({
        layout: setupLayout,
        compute: { module: setupModule, entryPoint: 'setup_main' },
      }),
    };

    // --- Bind groups.
    const bg0 = device.createBindGroup({
      layout: bgl0,
      entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: { buffer: scene.prims } },
        { binding: 2, resource: { buffer: filmBuffer } },
        { binding: 3, resource: { buffer: traceBuffer } },
        { binding: 4, resource: { buffer: splatBuffer } },
      ],
    });
    const bg1 = device.createBindGroup({
      layout: bgl1,
      entries: [
        { binding: 0, resource: { buffer: scene.cie } },
        { binding: 1, resource: { buffer: scene.spectrum } },
      ],
    });
    const queueGroups = new Map<string, GPUBindGroup>();
    const makeQueueGroup = (name: string, input: Queue, output: Queue): void => {
      queueGroups.set(
        name,
        device.createBindGroup({
          layout: bgl2,
          entries: [
            { binding: 0, resource: { buffer: input.data } },
            { binding: 2, resource: { buffer: output.data } },
            { binding: 4, resource: { buffer: input.count } },
            { binding: 5, resource: { buffer: output.count } },
          ],
        }),
      );
    };
    makeQueueGroup('AtoB', queues[0], queues[1]);
    makeQueueGroup('BtoA', queues[1], queues[0]);
    const setupGroups = new Map<string, GPUBindGroup>();
    const makeSetupGroup = (name: string, input: Queue, next: Queue): void => {
      setupGroups.set(
        name,
        device.createBindGroup({
          layout: setupBgl,
          entries: [
            { binding: 0, resource: { buffer: input.count } },
            { binding: 1, resource: { buffer: argsBuffer } },
            { binding: 2, resource: { buffer: next.count } },
          ],
        }),
      );
    };
    makeSetupGroup('AtoB', queues[0], queues[1]);
    makeSetupGroup('BtoA', queues[1], queues[0]);

    return new LightWavefrontRenderer(
      ctx,
      options,
      uniformBuffer,
      uniformData,
      filmBuffer,
      queues,
      argsBuffer,
      traceBuffer,
      pipelines,
      { bg0, bg1 },
      queueGroups,
      setupGroups,
    );
  }

  /** Render one wave: W·H light paths (one per slot), the whole dispatch
   * graph plus the splat resolve in one encoder. */
  renderWave(waveIndex: number): void {
    const device = this.ctx.device;
    const u32 = new Uint32Array(this.uniformData);
    u32[18] = waveIndex;
    u32[19] = 1;
    device.queue.writeBuffer(this.uniformBuffer, 0, this.uniformData);
    for (const queue of this.queues) {
      device.queue.writeBuffer(queue.count, 0, new Uint32Array([0]));
    }

    const encoder = device.createCommandEncoder();
    const renderPass = (
      pipeline: GPUComputePipeline,
      queueGroup: GPUBindGroup,
      dispatch: (pass: GPUComputePassEncoder) => void,
    ): void => {
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, this.renderGroups.bg0);
      pass.setBindGroup(1, this.renderGroups.bg1);
      pass.setBindGroup(2, queueGroup);
      dispatch(pass);
      pass.end();
    };
    const setupPass = (name: string): void => {
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.pipelines.setup!);
      pass.setBindGroup(0, this.setupGroups.get(name)!);
      pass.dispatchWorkgroups(1);
      pass.end();
    };

    // Emission raygen appends into queue A (bound as B→A's output).
    renderPass(this.pipelines.raygen!, this.queueGroups.get('BtoA')!, (pass) =>
      pass.dispatchWorkgroups(
        Math.ceil(this.options.width / 8),
        Math.ceil(this.options.height / 8),
      ),
    );
    for (let bounce = 0; bounce < this.options.maxDepth; bounce++) {
      const name = bounce % 2 === 0 ? 'AtoB' : 'BtoA';
      setupPass(name);
      renderPass(this.pipelines.bounce!, this.queueGroups.get(name)!, (pass) =>
        pass.dispatchWorkgroupsIndirect(this.argsBuffer, 0),
      );
    }
    // The per-wave resolve: quanta → float film, accumulators zeroed.
    renderPass(this.pipelines.resolve!, this.queueGroups.get('BtoA')!, (pass) =>
      pass.dispatchWorkgroups(Math.ceil((this.options.width * this.options.height) / 64)),
    );

    device.queue.submit([encoder.finish()]);
  }

  readFilm(): Promise<Float32Array> {
    return readFilmBuffer(
      this.ctx.device,
      this.filmBuffer,
      this.options.width * this.options.height,
    );
  }

  /** The light microscope's GPU side (design/07 amendment): point the debug
   * uniform at one slot of one wave, render that wave over a poisoned light
   * trace buffer, and decode the dump into the shared PathRecord. The film
   * splat is discarded — traceSlot is a diagnostic, not accumulation. */
  async traceSlot(slotX: number, slotY: number, wave: number): Promise<PathRecord> {
    setDebugTarget(this.uniformData, {
      pixelX: slotX,
      pixelY: slotY,
      sampleIndex: wave,
      width: this.options.width,
    });
    this.ctx.device.queue.writeBuffer(
      this.traceBuffer,
      0,
      poisonLightTraceData(this.options.maxDepth),
    );
    this.renderWave(wave);
    const raw = await readLightTrace(this.ctx.device, this.traceBuffer, this.options.maxDepth);
    setDebugTarget(this.uniformData, null);
    return decodeLightTrace(raw, {
      key: { pixelX: slotX, pixelY: slotY, sampleIndex: wave, seed: this.options.seed },
      width: this.options.width,
      maxDepth: this.options.maxDepth,
    });
  }
}

/** Read back the light trace buffer as f32. */
async function readLightTrace(
  device: GPUDevice,
  buffer: GPUBuffer,
  maxDepth: number,
): Promise<Float32Array> {
  const byteLength = lightTraceBufferBytes(maxDepth);
  const staging = device.createBuffer({
    size: byteLength,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyBufferToBuffer(buffer, 0, staging, 0, byteLength);
  device.queue.submit([encoder.finish()]);
  await staging.mapAsync(GPUMapMode.READ);
  const data = new Float32Array(staging.getMappedRange().slice(0));
  staging.unmap();
  staging.destroy();
  return data;
}
