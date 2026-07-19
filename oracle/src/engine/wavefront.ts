// Wavefront host orchestration for R1 and R2 (design/03): records-in-queues,
// double-buffered ray queues, setup-kernel → indirect-dispatch chains (the
// P3 idiom), whole wave in one encoder, no CPU readback inside a wave.
// Explicit bind-group layouts throughout (milestone-0 lesson: `layout:
// 'auto'` silently no-ops shared bind groups).

import pathRecordWgsl from './path-record.wgsl?raw';
import raygenWgsl from './raygen.wgsl?raw';
import wavefrontShadeWgsl from './wavefront-shade.wgsl?raw';
import r1Wgsl from './r1-wavefront.wgsl?raw';
import r2Wgsl from './r2-wavefront.wgsl?raw';
import setupWgsl from './setup.wgsl?raw';

import type { PinholeCameraSpec } from '../endpoints/camera';
import type { Vec3 } from '../geometry/vec';
import type { PathTranscript } from '../reference/transcript';
import { assembleShader } from './assemble';
import type { DeviceContext } from './device';
import { PATH_RECORD, emitRecordWgsl, queueStreamBytes, type RecordLayout } from './record-layout';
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

export type WavefrontVariant = 'r1' | 'r2';

interface Queue {
  readonly streams: GPUBuffer[];
  readonly count: GPUBuffer;
}

const STORAGE_RO: GPUBufferBindingLayout = { type: 'read-only-storage' };
const STORAGE_RW: GPUBufferBindingLayout = { type: 'storage' };

export class WavefrontRenderer {
  private constructor(
    private readonly ctx: DeviceContext,
    private readonly options: RenderOptions,
    private readonly variant: WavefrontVariant,
    private readonly uniformBuffer: GPUBuffer,
    private readonly uniformData: ArrayBuffer,
    private readonly filmBuffer: GPUBuffer,
    private readonly traceBuffer: GPUBuffer,
    private readonly cameraPosition: Vec3,
    private readonly queues: Queue[],
    private readonly argsBuffer: GPUBuffer,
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
    variant: WavefrontVariant,
    layout: RecordLayout = 'aos',
  ): WavefrontRenderer {
    const device = ctx.device;
    const capacity = options.width * options.height;
    const streamsPerQueue = layout === 'aos' ? 1 : 2;

    // --- Buffers.
    const makeQueue = (): Queue => ({
      streams: queueStreamBytes(PATH_RECORD, layout, capacity).map((bytes) =>
        device.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE }),
      ),
      count: device.createBuffer({
        size: 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      }),
    });
    // Queues: 0 = ray A, 1 = ray B, and for R2 also 2 = hit queue.
    const queues = [makeQueue(), makeQueue()];
    if (variant === 'r2') queues.push(makeQueue());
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
    const traceBuffer = createTraceBuffer(device, options.maxDepth);

    // --- Explicit layouts (shared across all render pipelines).
    const compute = GPUShaderStage.COMPUTE;
    const bgl0 = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: compute, buffer: { type: 'uniform' } },
        { binding: 1, visibility: compute, buffer: STORAGE_RO },
        { binding: 2, visibility: compute, buffer: STORAGE_RW },
        { binding: 3, visibility: compute, buffer: STORAGE_RW },
      ],
    });
    const bgl1 = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: compute, buffer: STORAGE_RO },
        { binding: 1, visibility: compute, buffer: STORAGE_RO },
      ],
    });
    const queueEntries: GPUBindGroupLayoutEntry[] = [
      { binding: 0, visibility: compute, buffer: STORAGE_RO },
      { binding: 2, visibility: compute, buffer: STORAGE_RW },
      { binding: 4, visibility: compute, buffer: STORAGE_RO },
      { binding: 5, visibility: compute, buffer: STORAGE_RW },
    ];
    if (layout === 'hybrid') {
      queueEntries.push(
        { binding: 1, visibility: compute, buffer: STORAGE_RO },
        { binding: 3, visibility: compute, buffer: STORAGE_RW },
      );
    }
    const bgl2 = device.createBindGroupLayout({ entries: queueEntries });
    const renderLayout = device.createPipelineLayout({
      bindGroupLayouts: [bgl0, bgl1, bgl2],
    });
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
        emitRecordWgsl(PATH_RECORD, layout),
        pathRecordWgsl,
        wavefrontShadeWgsl,
        raygenWgsl,
        variant === 'r1' ? r1Wgsl : r2Wgsl,
      ]),
    });
    const setupModule = device.createShaderModule({ code: setupWgsl });
    const makePipeline = (entryPoint: string): GPUComputePipeline =>
      device.createComputePipeline({
        layout: renderLayout,
        compute: { module: renderModule, entryPoint },
      });
    const pipelines: Record<string, GPUComputePipeline> = {
      raygen: makePipeline('raygen_main'),
      setup: device.createComputePipeline({
        layout: setupLayout,
        compute: { module: setupModule, entryPoint: 'setup_main' },
      }),
    };
    if (variant === 'r1') {
      pipelines.bounce = makePipeline('bounce_main');
    } else {
      pipelines.intersect = makePipeline('intersect_main');
      pipelines.shade = makePipeline('shade_main');
    }

    // --- Bind groups.
    const bg0 = device.createBindGroup({
      layout: bgl0,
      entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: { buffer: scene.prims } },
        { binding: 2, resource: { buffer: filmBuffer } },
        { binding: 3, resource: { buffer: traceBuffer } },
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
      const entries: GPUBindGroupEntry[] = [
        { binding: 0, resource: { buffer: input.streams[0]! } },
        { binding: 2, resource: { buffer: output.streams[0]! } },
        { binding: 4, resource: { buffer: input.count } },
        { binding: 5, resource: { buffer: output.count } },
      ];
      if (streamsPerQueue === 2) {
        entries.push(
          { binding: 1, resource: { buffer: input.streams[1]! } },
          { binding: 3, resource: { buffer: output.streams[1]! } },
        );
      }
      queueGroups.set(name, device.createBindGroup({ layout: bgl2, entries }));
    };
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
    const [rayA, rayB, hitQ] = queues;
    if (variant === 'r1') {
      makeQueueGroup('AtoB', rayA!, rayB!);
      makeQueueGroup('BtoA', rayB!, rayA!);
      makeSetupGroup('AtoB', rayA!, rayB!);
      makeSetupGroup('BtoA', rayB!, rayA!);
    } else {
      makeQueueGroup('AtoH', rayA!, hitQ!);
      makeQueueGroup('BtoH', rayB!, hitQ!);
      makeQueueGroup('HtoA', hitQ!, rayA!);
      makeQueueGroup('HtoB', hitQ!, rayB!);
      makeSetupGroup('AtoH', rayA!, hitQ!);
      makeSetupGroup('BtoH', rayB!, hitQ!);
      makeSetupGroup('HtoA', hitQ!, rayA!);
      makeSetupGroup('HtoB', hitQ!, rayB!);
    }

    return new WavefrontRenderer(
      ctx,
      options,
      variant,
      uniformBuffer,
      uniformData,
      filmBuffer,
      traceBuffer,
      camera.position,
      queues,
      argsBuffer,
      pipelines,
      { bg0, bg1 },
      queueGroups,
      setupGroups,
    );
  }

  /** The path microscope's GPU side (design/07): point the debug uniform at
   * one (pixel, sample), render that sample's wave over a poisoned trace
   * buffer, and decode the dump into the shared transcript type. */
  async traceSample(px: number, py: number, sampleIndex: number): Promise<PathTranscript> {
    setDebugTarget(this.uniformData, {
      pixelX: px,
      pixelY: py,
      sampleIndex,
      width: this.options.width,
    });
    poisonTraceBuffer(this.ctx.device, this.traceBuffer, this.options.maxDepth);
    this.renderWave(sampleIndex);
    const raw = await readTraceBuffer(this.ctx.device, this.traceBuffer, this.options.maxDepth);
    setDebugTarget(this.uniformData, null);
    return decodeTrace(raw, {
      key: { pixelX: px, pixelY: py, sampleIndex, seed: this.options.seed },
      cameraOrigin: this.cameraPosition,
      maxDepth: this.options.maxDepth,
    });
  }

  /** Render one wave: one sample per pixel at `sampleIndex`, the whole
   * dispatch graph in one encoder, sizes resolved device-side. */
  renderWave(sampleIndex: number): void {
    const device = this.ctx.device;
    const u32 = new Uint32Array(this.uniformData);
    u32[18] = sampleIndex;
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

    // Raygen appends into ray queue A (bound as the output of B→A).
    renderPass(
      this.pipelines.raygen!,
      this.queueGroups.get(this.variant === 'r1' ? 'BtoA' : 'HtoA')!,
      (pass) =>
        pass.dispatchWorkgroups(
          Math.ceil(this.options.width / 8),
          Math.ceil(this.options.height / 8),
        ),
    );

    for (let bounce = 0; bounce < this.options.maxDepth; bounce++) {
      const currentIsA = bounce % 2 === 0;
      if (this.variant === 'r1') {
        const name = currentIsA ? 'AtoB' : 'BtoA';
        setupPass(name);
        renderPass(this.pipelines.bounce!, this.queueGroups.get(name)!, (pass) =>
          pass.dispatchWorkgroupsIndirect(this.argsBuffer, 0),
        );
      } else {
        const toHit = currentIsA ? 'AtoH' : 'BtoH';
        const fromHit = currentIsA ? 'HtoB' : 'HtoA';
        setupPass(toHit);
        renderPass(this.pipelines.intersect!, this.queueGroups.get(toHit)!, (pass) =>
          pass.dispatchWorkgroupsIndirect(this.argsBuffer, 0),
        );
        setupPass(fromHit);
        renderPass(this.pipelines.shade!, this.queueGroups.get(fromHit)!, (pass) =>
          pass.dispatchWorkgroupsIndirect(this.argsBuffer, 0),
        );
      }
    }

    device.queue.submit([encoder.finish()]);
  }

  readFilm(): Promise<Float32Array> {
    return readFilmBuffer(
      this.ctx.device,
      this.filmBuffer,
      this.options.width * this.options.height,
    );
  }
}
