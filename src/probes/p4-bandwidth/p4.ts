// P4 — the cost-vs-bytes curve for streaming per-path records (the hot-record
// budget, design/01 open question 2), plus AoS/SoA/hybrid layout deltas at 64 B.

import kernelWgsl from './p4.wgsl?raw';
import type { DeviceContext } from '../../engine/device';
import { createZeroBuffer, createBufferWithData } from '../harness/buffers';
import { createSharedLayout } from '../harness/layout';
import { timeSubmissions } from '../harness/timing';
import type { Reporter } from '../harness/report';

const N = 1 << 19; // records; 128 B × 2^19 = 64 MiB, inside default limits
const K = 16; // repetitions per submission

export async function runP4(ctx: DeviceContext, report: Reporter): Promise<void> {
  const module = ctx.device.createShaderModule({ code: kernelWgsl });
  const layout = createSharedLayout(ctx, [
    'storage',
    'storage',
    'storage',
    'storage',
    'storage',
    'uniform',
  ]);
  const countBuffer = createBufferWithData(ctx, new Uint32Array([N]), GPUBufferUsage.UNIFORM);
  const aos = createZeroBuffer(ctx, N * 128, GPUBufferUsage.STORAGE);
  // SoA/hybrid buffers sized for the 64-byte-record variants.
  const soa = Array.from({ length: 4 }, () =>
    createZeroBuffer(ctx, N * 32, GPUBufferUsage.STORAGE),
  );
  const bindGroup = layout.bindGroup([aos, soa[0]!, soa[1]!, soa[2]!, soa[3]!, countBuffer]);

  const run = async (entryPoint: string, strideVec4: number, label: string, bytes: number) => {
    const pipeline = ctx.device.createComputePipeline({
      layout: layout.pipelineLayout,
      compute: { module, entryPoint, constants: { STRIDE: strideVec4 } },
    });
    const t = await timeSubmissions(ctx, (encoder) => {
      for (let i = 0; i < K; i++) {
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.dispatchWorkgroups(Math.ceil(N / 128));
        pass.end();
      }
    });
    const msPerPass = t.wallMs / K;
    const gbPerS = (2 * bytes * N) / (msPerPass / 1000) / 1e9;
    report.log({
      probe: 'P4',
      case: label,
      params: { records: N, bytesPerRecord: bytes, reps: K },
      numbers: {
        nsPerRecord: (msPerPass * 1e6) / N,
        effectiveGBps: gbPerS,
        ...(t.gpuMs !== undefined ? { gpuMsPerPass: t.gpuMs / K } : {}),
      },
    });
  };

  // The size curve (AoS).
  for (const bytes of [16, 32, 48, 64, 96, 128]) {
    await run('rmw_aos', bytes / 16, `AoS ${bytes}B`, bytes);
  }
  // Layout variants at 64 B.
  await run('rmw_soa4', 4, 'SoA×4 64B', 64);
  await run('rmw_hybrid2', 4, 'hybrid×2 64B', 64);
}
