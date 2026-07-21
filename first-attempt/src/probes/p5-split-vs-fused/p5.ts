// P5 — megakernel vs classified two-queue wavefront across a divergence sweep.
// Correctness: GPU megakernel vs a TS oracle at small N, then megakernel vs
// wavefront agreement at full N. Cost: both variants timed per divergence
// fraction; the output is the crossover curve.

import samplingWgsl from '../../sampling/sampling.wgsl?raw';
import kernelWgsl from './p5.wgsl?raw';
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
const CHEAP_ROUNDS = 4;
const EXPENSIVE_ROUNDS = 64;
const WG = 128;

function oracle(itemCount: number, threshold: number): Uint32Array {
  const records = new Uint32Array(itemCount * 16);
  for (let v = 0; v < itemCount * 4; v++) {
    const [a, b, c, d] = pcg4d(v, 0xaaaa, 0xbbbb, 0xcccc);
    records.set([a, b, c, d], v * 4);
  }
  for (let bounce = 0; bounce < BOUNCES; bounce++) {
    for (let item = 0; item < itemCount; item++) {
      const expensive = pcg4d(item, bounce, 0xd1ce, 0x5eed)[0] < threshold;
      const rounds = expensive ? EXPENSIVE_ROUNDS : CHEAP_ROUNDS;
      const base = item * 16;
      let state =
        (records[base]! ^ records[base + 5]! ^ records[base + 10]! ^ records[base + 15]!) >>> 0;
      for (let r = 0; r < rounds; r++) state = pcg4d(state, r, 0x777, 0x123)[0];
      for (let w = 0; w < 16; w++) records[base + w] = (records[base + w]! + state) >>> 0;
    }
  }
  return records;
}

export async function runP5(ctx: DeviceContext, report: Reporter): Promise<boolean> {
  const module = ctx.device.createShaderModule({ code: samplingWgsl + '\n' + kernelWgsl });
  const mainLayout = createSharedLayout(ctx, [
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
    init: make('init_records'),
    mega: make('mega'),
    frameInit: make('wf_frame_init'),
    resetQueues: make('wf_reset_queues'),
    classify: make('wf_classify'),
    setup: make('wf_setup_indirect', setupPipelineLayout),
    cheap: make('wf_cheap'),
    expensive: make('wf_expensive'),
    advance: make('wf_advance_bounce'),
  };

  const records = createZeroBuffer(ctx, N * 64, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const cheapQueue = createZeroBuffer(ctx, 4 + N * 4, GPUBufferUsage.STORAGE);
  const expensiveQueue = createZeroBuffer(ctx, 4 + N * 4, GPUBufferUsage.STORAGE);
  const indirectArgs = createZeroBuffer(ctx, 32, GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT);
  const bounceState = createZeroBuffer(ctx, 4, GPUBufferUsage.STORAGE);
  const paramsBuffer = createBufferWithData(
    ctx,
    new Uint32Array([N, 0, BOUNCES, 0]),
    GPUBufferUsage.UNIFORM,
  );

  const sharedBindGroup = mainLayout.bindGroup([
    records,
    cheapQueue,
    expensiveQueue,
    bounceState,
    paramsBuffer,
  ]);
  const indirectBindGroup = indirectLayout.bindGroup([indirectArgs]);

  const pass = (
    encoder: GPUCommandEncoder,
    pipeline: GPUComputePipeline,
    dispatch: (p: GPUComputePassEncoder) => void,
  ) => {
    const p = encoder.beginComputePass();
    p.setPipeline(pipeline);
    p.setBindGroup(0, sharedBindGroup);
    dispatch(p);
    p.end();
  };

  const encodeMega = (encoder: GPUCommandEncoder, itemCount: number) => {
    pass(encoder, pipelines.init, (p) => p.dispatchWorkgroups(Math.ceil((itemCount * 4) / WG)));
    pass(encoder, pipelines.mega, (p) => p.dispatchWorkgroups(Math.ceil(itemCount / WG)));
  };

  const encodeWavefront = (encoder: GPUCommandEncoder, itemCount: number) => {
    pass(encoder, pipelines.init, (p) => p.dispatchWorkgroups(Math.ceil((itemCount * 4) / WG)));
    pass(encoder, pipelines.frameInit, (p) => p.dispatchWorkgroups(1));
    for (let bounce = 0; bounce < BOUNCES; bounce++) {
      pass(encoder, pipelines.resetQueues, (p) => p.dispatchWorkgroups(1));
      pass(encoder, pipelines.classify, (p) => p.dispatchWorkgroups(Math.ceil(itemCount / WG)));
      pass(encoder, pipelines.setup, (p) => {
        p.setBindGroup(1, indirectBindGroup);
        p.dispatchWorkgroups(1);
      });
      pass(encoder, pipelines.cheap, (p) => p.dispatchWorkgroupsIndirect(indirectArgs, 0));
      pass(encoder, pipelines.expensive, (p) => p.dispatchWorkgroupsIndirect(indirectArgs, 16));
      pass(encoder, pipelines.advance, (p) => p.dispatchWorkgroups(1));
    }
  };

  const setParams = (itemCount: number, threshold: number) =>
    ctx.device.queue.writeBuffer(
      paramsBuffer,
      0,
      new Uint32Array([itemCount, threshold, BOUNCES, 0]),
    );

  const runOnce = async (encode: (e: GPUCommandEncoder, n: number) => void, itemCount: number) => {
    const encoder = ctx.device.createCommandEncoder();
    encode(encoder, itemCount);
    ctx.device.queue.submit([encoder.finish()]);
    return readbackU32(ctx, records, itemCount * 64);
  };

  // Correctness: small-N against the TS oracle, both variants.
  let allPassed = true;
  const SMALL = 4096;
  const threshold25 = Math.floor(0.25 * 2 ** 32);
  setParams(SMALL, threshold25);
  const expected = oracle(SMALL, threshold25);
  for (const [name, encode] of [
    ['megakernel', encodeMega],
    ['wavefront', encodeWavefront],
  ] as const) {
    const actual = await runOnce(encode, SMALL);
    const mismatch = firstMismatch(actual, expected);
    allPassed &&= mismatch === -1;
    report.log({
      probe: 'P5',
      case: `${name} correctness vs TS oracle`,
      params: { items: SMALL, fraction: 0.25, bounces: BOUNCES },
      numbers:
        mismatch === -1 ? { result: 'PASS' } : { result: 'FAIL', firstMismatchWord: mismatch },
    });
  }

  // Full-N agreement between variants, then the timing sweep.
  for (const fraction of [0, 0.01, 0.05, 0.25, 0.5]) {
    const threshold = Math.floor(fraction * 2 ** 32);
    setParams(N, threshold);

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
      probe: 'P5',
      case: 'megakernel vs wavefront',
      params: { items: N, fraction, bounces: BOUNCES },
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
