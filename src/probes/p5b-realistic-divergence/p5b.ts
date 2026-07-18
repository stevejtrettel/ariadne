// P5b — megakernel vs wavefront with per-bounce termination and N-way material
// dispatch (the axes P5 omitted that a synthetic models faithfully; register
// pressure deliberately excluded). See docs/design/02-platform-probes.md.

import samplingWgsl from '../../sampling/sampling.wgsl?raw';
import kernelWgsl from './p5b.wgsl?raw';
import { pcg4d } from '../../sampling';
import type { DeviceContext } from '../../engine/device';
import {
  createZeroBuffer,
  createBufferWithData,
  readbackU32,
  firstMismatch,
} from '../harness/buffers';
import { createSharedLayout } from '../harness/layout';
import { timeSubmissions } from '../harness/timing';
import type { Reporter } from '../harness/report';

const N = 1 << 19;
const BOUNCES = 8;
const WG = 128;
const ROUNDS8 = [4, 8, 12, 16, 24, 32, 48, 64] as const;

export interface Config {
  nway: 2 | 8;
  survival: number; // per-bounce survival probability; 1 disables termination
}

export function thresholdOf(survival: number): number {
  return Math.min(0xffffffff, Math.floor(survival * 2 ** 32));
}

function classOf(item: number, bounce: number, nway: number): number {
  const c = pcg4d(item, bounce, 0xc1a55, 0x8e7)[0] % nway;
  return nway === 2 ? c * 7 : c;
}

export function oracle(itemCount: number, config: Config): Uint32Array {
  const threshold = thresholdOf(config.survival);
  const records = new Uint32Array(itemCount * 16);
  for (let v = 0; v < itemCount * 4; v++) {
    const [a, b, c, d] = pcg4d(v, 0xaaaa, 0xbbbb, 0xcccc);
    records.set([a, b, c, d], v * 4);
  }
  for (let item = 0; item < itemCount; item++) {
    for (let bounce = 0; bounce < BOUNCES; bounce++) {
      const rounds = ROUNDS8[classOf(item, bounce, config.nway)]!;
      const base = item * 16;
      let state =
        (records[base]! ^ records[base + 5]! ^ records[base + 10]! ^ records[base + 15]!) >>> 0;
      for (let r = 0; r < rounds; r++) state = pcg4d(state, r, 0x777, 0x123)[0];
      for (let w = 0; w < 16; w++) records[base + w] = (records[base + w]! + state) >>> 0;
      if (pcg4d(item, bounce, 0x5a1e, 0xdec4)[0] >= threshold) break;
    }
  }
  return records;
}

export async function runP5b(ctx: DeviceContext, report: Reporter): Promise<boolean> {
  const module = ctx.device.createShaderModule({ code: samplingWgsl + '\n' + kernelWgsl });
  const mainLayout = createSharedLayout(ctx, [
    'storage',
    'storage',
    'storage',
    'storage',
    'storage',
    'storage',
    'uniform',
  ]);
  const indirectLayout = createSharedLayout(ctx, ['storage']);
  const setupPipelineLayout = ctx.device.createPipelineLayout({
    bindGroupLayouts: [mainLayout.bindGroupLayout, indirectLayout.bindGroupLayout],
  });
  const make = (entryPoint: string, layout: GPUPipelineLayout = mainLayout.pipelineLayout) =>
    ctx.device.createComputePipeline({ layout, compute: { module, entryPoint } });

  const pipelines = {
    init: make('init'),
    mega: make('mega'),
    reset: make('b_reset'),
    setupClassify: make('b_setup_classify', setupPipelineLayout),
    classify: make('b_classify'),
    setupMats: make('b_setup_mats', setupPipelineLayout),
    mats: Array.from({ length: 8 }, (_, c) => make(`mat${c}`)),
    advance: make('b_advance'),
  };

  const records = createZeroBuffer(ctx, N * 64, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const liveItems = createZeroBuffer(ctx, 2 * N * 4, GPUBufferUsage.STORAGE);
  const liveCounts = createZeroBuffer(ctx, 8, GPUBufferUsage.STORAGE);
  const matItems = createZeroBuffer(ctx, 8 * N * 4, GPUBufferUsage.STORAGE);
  const matCounts = createZeroBuffer(ctx, 32, GPUBufferUsage.STORAGE);
  const bounceState = createZeroBuffer(ctx, 4, GPUBufferUsage.STORAGE);
  const paramsBuffer = createBufferWithData(
    ctx,
    new Uint32Array([N, 0, BOUNCES, 8]),
    GPUBufferUsage.UNIFORM,
  );
  const indirectArgs = createZeroBuffer(ctx, 144, GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT);

  const sharedBindGroup = mainLayout.bindGroup([
    records,
    liveItems,
    liveCounts,
    matItems,
    matCounts,
    bounceState,
    paramsBuffer,
  ]);
  const indirectBindGroup = indirectLayout.bindGroup([indirectArgs]);

  const pass = (
    encoder: GPUCommandEncoder,
    pipeline: GPUComputePipeline,
    dispatch: (p: GPUComputePassEncoder) => void,
    withIndirectGroup = false,
  ) => {
    const p = encoder.beginComputePass();
    p.setPipeline(pipeline);
    p.setBindGroup(0, sharedBindGroup);
    if (withIndirectGroup) p.setBindGroup(1, indirectBindGroup);
    dispatch(p);
    p.end();
  };

  const encodeMega = (encoder: GPUCommandEncoder, itemCount: number) => {
    pass(encoder, pipelines.init, (p) => p.dispatchWorkgroups(Math.ceil((itemCount * 4) / WG)));
    pass(encoder, pipelines.mega, (p) => p.dispatchWorkgroups(Math.ceil(itemCount / WG)));
  };

  const encodeWavefront = (encoder: GPUCommandEncoder, itemCount: number) => {
    pass(encoder, pipelines.init, (p) => p.dispatchWorkgroups(Math.ceil((itemCount * 4) / WG)));
    for (let bounce = 0; bounce < BOUNCES; bounce++) {
      pass(encoder, pipelines.reset, (p) => p.dispatchWorkgroups(1));
      pass(encoder, pipelines.setupClassify, (p) => p.dispatchWorkgroups(1), true);
      pass(encoder, pipelines.classify, (p) => p.dispatchWorkgroupsIndirect(indirectArgs, 0));
      pass(encoder, pipelines.setupMats, (p) => p.dispatchWorkgroups(1), true);
      for (let c = 0; c < 8; c++) {
        pass(encoder, pipelines.mats[c]!, (p) =>
          p.dispatchWorkgroupsIndirect(indirectArgs, 16 * (c + 1)),
        );
      }
      pass(encoder, pipelines.advance, (p) => p.dispatchWorkgroups(1));
    }
  };

  const setParams = (itemCount: number, config: Config) =>
    ctx.device.queue.writeBuffer(
      paramsBuffer,
      0,
      new Uint32Array([itemCount, thresholdOf(config.survival), BOUNCES, config.nway]),
    );

  const runOnce = async (encode: (e: GPUCommandEncoder, n: number) => void, itemCount: number) => {
    const encoder = ctx.device.createCommandEncoder();
    encode(encoder, itemCount);
    ctx.device.queue.submit([encoder.finish()]);
    return readbackU32(ctx, records, itemCount * 64);
  };

  // Correctness at small N against the TS oracle, both variants.
  let allPassed = true;
  const SMALL = 4096;
  const oracleConfig: Config = { nway: 8, survival: 0.8 };
  setParams(SMALL, oracleConfig);
  const expected = oracle(SMALL, oracleConfig);
  for (const [name, encode] of [
    ['megakernel', encodeMega],
    ['wavefront', encodeWavefront],
  ] as const) {
    const actual = await runOnce(encode, SMALL);
    const mismatch = firstMismatch(actual, expected);
    allPassed &&= mismatch === -1;
    report.log({
      probe: 'P5b',
      case: `${name} correctness vs TS oracle`,
      params: { items: SMALL, ...oracleConfig, bounces: BOUNCES },
      numbers:
        mismatch === -1 ? { result: 'PASS' } : { result: 'FAIL', firstMismatchWord: mismatch },
    });
  }

  // The sweep: isolate N-way (no termination), isolate termination (binary),
  // then the combined realistic grid.
  const configs: Config[] = [
    { nway: 8, survival: 1 },
    { nway: 2, survival: 0.8 },
    { nway: 8, survival: 0.9 },
    { nway: 8, survival: 0.8 },
    { nway: 8, survival: 0.7 },
  ];

  for (const config of configs) {
    setParams(N, config);
    const megaOut = await runOnce(encodeMega, N);
    const wfOut = await runOnce(encodeWavefront, N);
    const agree = firstMismatch(megaOut, wfOut) === -1;
    allPassed &&= agree;

    const K = 4;
    const tMega = await timeSubmissions(ctx, (e) => {
      for (let i = 0; i < K; i++) encodeMega(e, N);
    });
    const tWf = await timeSubmissions(ctx, (e) => {
      for (let i = 0; i < K; i++) encodeWavefront(e, N);
    });
    report.log({
      probe: 'P5b',
      case: 'megakernel vs wavefront',
      params: { items: N, nway: config.nway, survival: config.survival, bounces: BOUNCES },
      numbers: {
        agreement: agree ? 'PASS' : 'FAIL',
        megaMsPerFrame: tMega.wallMs / K,
        wavefrontMsPerFrame: tWf.wallMs / K,
        ratio: tWf.wallMs / tMega.wallMs,
      },
    });
  }
  return allPassed;
}
