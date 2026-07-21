// P2 — dispatch overhead: µs per dispatch in one pass, across passes, and
// across passes with a data dependency; plus the cost of over-provisioned
// mostly-idle launches (pbrt's max-launch strategy, priced on our platform).

import kernelWgsl from './p2.wgsl?raw';
import type { DeviceContext } from '../../engine/device';
import { createZeroBuffer, createBufferWithData } from '../harness/buffers';
import { createSharedLayout } from '../harness/layout';
import { timeSubmissions } from '../harness/timing';
import type { Reporter } from '../harness/report';

export async function runP2(ctx: DeviceContext, report: Reporter): Promise<void> {
  const module = ctx.device.createShaderModule({ code: kernelWgsl });
  const layout = createSharedLayout(ctx, ['storage', 'storage', 'uniform']);
  const make = (entryPoint: string) =>
    ctx.device.createComputePipeline({
      layout: layout.pipelineLayout,
      compute: { module, entryPoint },
    });
  const touch = make('touch');
  const ping = make('pingpong');
  const pong = make('pingpong_back');
  const idle = make('idle');

  const a = createZeroBuffer(ctx, 8192, GPUBufferUsage.STORAGE);
  const b = createZeroBuffer(ctx, 8192, GPUBufferUsage.STORAGE);
  const liveCount = createBufferWithData(ctx, new Uint32Array([0]), GPUBufferUsage.UNIFORM);

  const sharedBind = layout.bindGroup([a, b, liveCount]);
  const touchBind = sharedBind;
  const pingBind = sharedBind;
  const pongBind = sharedBind;
  const idleBind = sharedBind;

  // Slope fit over K: per-dispatch cost = (t(K2) - t(K1)) / (K2 - K1),
  // which cancels fixed submission overhead.
  const K1 = 512;
  const K2 = 4096;

  for (const [name, encodeK] of [
    [
      'one pass, K dispatches',
      (encoder: GPUCommandEncoder, k: number) => {
        const pass = encoder.beginComputePass();
        pass.setPipeline(touch);
        pass.setBindGroup(0, touchBind);
        for (let i = 0; i < k; i++) pass.dispatchWorkgroups(1);
        pass.end();
      },
    ],
    [
      'pass per dispatch',
      (encoder: GPUCommandEncoder, k: number) => {
        for (let i = 0; i < k; i++) {
          const pass = encoder.beginComputePass();
          pass.setPipeline(touch);
          pass.setBindGroup(0, touchBind);
          pass.dispatchWorkgroups(1);
          pass.end();
        }
      },
    ],
    [
      'pass per dispatch, dependent',
      (encoder: GPUCommandEncoder, k: number) => {
        for (let i = 0; i < k; i++) {
          const pass = encoder.beginComputePass();
          pass.setPipeline(i % 2 === 0 ? ping : pong);
          pass.setBindGroup(0, i % 2 === 0 ? pingBind : pongBind);
          pass.dispatchWorkgroups(1);
          pass.end();
        }
      },
    ],
  ] as const) {
    const t1 = await timeSubmissions(ctx, (e) => encodeK(e, K1));
    const t2 = await timeSubmissions(ctx, (e) => encodeK(e, K2));
    const usPerDispatch = ((t2.wallMs - t1.wallMs) / (K2 - K1)) * 1000;
    report.log({
      probe: 'P2',
      case: name,
      params: { K1, K2 },
      numbers: {
        usPerDispatch,
        wallMsAtK1: t1.wallMs,
        wallMsAtK2: t2.wallMs,
        ...(t2.gpuMs !== undefined ? { gpuMsAtK2: t2.gpuMs } : {}),
      },
    });
  }

  // Over-provisioned idle launches: max grid of 2^20 threads, live count swept
  // down. Repeat each launch enough times to defeat quantization.
  const MAX_THREADS = 1 << 20;
  const REPEATS = 64;
  for (const live of [MAX_THREADS, 1 << 16, 1 << 12, 1 << 6]) {
    ctx.device.queue.writeBuffer(liveCount, 0, new Uint32Array([live]));
    const t = await timeSubmissions(ctx, (encoder) => {
      const pass = encoder.beginComputePass();
      pass.setPipeline(idle);
      pass.setBindGroup(0, idleBind);
      for (let i = 0; i < REPEATS; i++) pass.dispatchWorkgroups(MAX_THREADS / 256);
      pass.end();
    });
    report.log({
      probe: 'P2',
      case: 'over-provisioned launch',
      params: { maxThreads: MAX_THREADS, live, repeats: REPEATS },
      numbers: {
        usPerLaunch: (t.wallMs / REPEATS) * 1000,
        ...(t.gpuMs !== undefined ? { gpuUsPerLaunch: (t.gpuMs / REPEATS) * 1000 } : {}),
      },
    });
  }
}
