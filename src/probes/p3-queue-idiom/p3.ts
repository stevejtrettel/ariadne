// P3 — correctness and cost of the queue idiom under three dispatch
// strategies, across a live-fraction sweep (a frame's queues drain as paths
// terminate; the strategies' relative costs may cross over as they do).

import samplingWgsl from '../../sampling/sampling.wgsl?raw';
import kernelWgsl from './p3.wgsl?raw';
import { pcg4d } from '../../sampling';
import type { DeviceContext } from '../../engine/device';
import { createZeroBuffer, createBufferWithData, readbackU32 } from '../harness/buffers';
import { createSharedLayout } from '../harness/layout';
import { timeSubmissions } from '../harness/timing';
import type { Reporter } from '../harness/report';

const N = 1 << 20;
const WG = 64;
const SEL_KEY = [0x51e23, 0x9b4a, 0x1c0de] as const;

function oracle(threshold: number): { count: number; checksum: number } {
  let count = 0;
  let checksum = 0;
  for (let item = 0; item < N; item++) {
    if (pcg4d(item, SEL_KEY[0], SEL_KEY[1], SEL_KEY[2])[0] < threshold) {
      count++;
      checksum = (checksum + pcg4d(item, 0xc0ffee, 0xbeef, 0xf00d)[0]) >>> 0;
    }
  }
  return { count, checksum };
}

export async function runP3(ctx: DeviceContext, report: Reporter): Promise<boolean> {
  const module = ctx.device.createShaderModule({ code: samplingWgsl + '\n' + kernelWgsl });
  const mainLayout = createSharedLayout(ctx, ['storage', 'storage', 'uniform']);
  const indirectLayout = createSharedLayout(ctx, ['storage']);
  const setupPipelineLayout = ctx.device.createPipelineLayout({
    bindGroupLayouts: [mainLayout.bindGroupLayout, indirectLayout.bindGroupLayout],
  });
  const make = (entryPoint: string, layout: GPUPipelineLayout = mainLayout.pipelineLayout) =>
    ctx.device.createComputePipeline({ layout, compute: { module, entryPoint } });
  const reset = make('reset');
  const produce = make('produce');
  const setup = make('setup_indirect', setupPipelineLayout);
  const consume = make('consume');

  const queueBuffer = createZeroBuffer(
    ctx,
    4 + N * 4,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  );
  const indirectBuffer = createZeroBuffer(
    ctx,
    12,
    GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT,
  );
  const checksumBuffer = createZeroBuffer(ctx, 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const paramsBuffer = createBufferWithData(
    ctx,
    new Uint32Array([N, 0, 0, 0]),
    GPUBufferUsage.UNIFORM,
  );

  // One explicit layout serves every entry point; with 'auto', layouts would
  // contain only each kernel's used bindings and full-set bind groups would
  // fail validation (a bug this probe caught in its first run).
  const sharedBindGroup = mainLayout.bindGroup([queueBuffer, checksumBuffer, paramsBuffer]);
  const indirectBindGroup = indirectLayout.bindGroup([indirectBuffer]);

  let allPassed = true;

  for (const fraction of [0.9, 0.5, 0.1, 0.01]) {
    const threshold = Math.min(0xffffffff, Math.floor(fraction * 2 ** 32));
    ctx.device.queue.writeBuffer(paramsBuffer, 0, new Uint32Array([N, threshold, 0, 0]));
    const expected = oracle(threshold);

    // The three strategies encode the same logical frame-step.
    const strategies: Record<string, (encoder: GPUCommandEncoder) => void> = {
      'direct (CPU-known)': (encoder) => {
        step(encoder, [
          [reset, 1],
          [produce, Math.ceil(N / WG)],
          [consume, Math.max(1, Math.ceil(expected.count / WG))],
        ]);
      },
      indirect: (encoder) => {
        const pass = (
          pipeline: GPUComputePipeline,
          dispatch: (p: GPUComputePassEncoder) => void,
        ) => {
          const p = encoder.beginComputePass();
          p.setPipeline(pipeline);
          p.setBindGroup(0, sharedBindGroup);
          dispatch(p);
          p.end();
        };
        pass(reset, (p) => p.dispatchWorkgroups(1));
        pass(produce, (p) => p.dispatchWorkgroups(Math.ceil(N / WG)));
        pass(setup, (p) => {
          p.setBindGroup(1, indirectBindGroup);
          p.dispatchWorkgroups(1);
        });
        pass(consume, (p) => p.dispatchWorkgroupsIndirect(indirectBuffer, 0));
      },
      'max-launch': (encoder) => {
        step(encoder, [
          [reset, 1],
          [produce, Math.ceil(N / WG)],
          [consume, Math.ceil(N / WG)], // capacity-sized; excess threads exit
        ]);
      },
    };

    function step(encoder: GPUCommandEncoder, dispatches: [GPUComputePipeline, number][]): void {
      for (const [pipeline, workgroups] of dispatches) {
        const p = encoder.beginComputePass();
        p.setPipeline(pipeline);
        p.setBindGroup(0, sharedBindGroup);
        p.dispatchWorkgroups(workgroups);
        p.end();
      }
    }

    for (const [name, encode] of Object.entries(strategies)) {
      // Correctness first: one run, readback, compare count and checksum.
      const encoder = ctx.device.createCommandEncoder();
      encode(encoder);
      ctx.device.queue.submit([encoder.finish()]);
      const [count] = await readbackU32(ctx, queueBuffer, 4);
      const [checksum] = await readbackU32(ctx, checksumBuffer, 4);
      const correct = count === expected.count && checksum === expected.checksum;
      allPassed &&= correct;

      // Then cost: K repetitions of the full step per submission.
      const K = 32;
      const t = await timeSubmissions(ctx, (e) => {
        for (let i = 0; i < K; i++) encode(e);
      });
      report.log({
        probe: 'P3',
        case: name,
        params: { N, fraction, live: expected.count },
        numbers: {
          correctness: correct ? 'PASS' : `FAIL count=${count} expected=${expected.count}`,
          usPerStep: (t.wallMs / K) * 1000,
          ...(t.gpuMs !== undefined ? { gpuUsPerStep: (t.gpuMs / K) * 1000 } : {}),
        },
      });
    }
  }
  return allPassed;
}
