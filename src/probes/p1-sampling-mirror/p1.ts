// P1 — the WGSL sampling mirror, verified bit-for-bit against the TS oracle.
// Pass criterion: zero mismatches across every case, including u32 extremes.

import samplingWgsl from '../../sampling/sampling.wgsl?raw';
import kernelWgsl from './p1.wgsl?raw';
import { pcg4d, u32ToUnitF32 } from '../../sampling';
import type { DeviceContext } from '../../engine/device';
import {
  createBufferWithData,
  createZeroBuffer,
  readbackU32,
  firstMismatch,
} from '../harness/buffers';
import type { Reporter } from '../harness/report';

const SEED = 0xa11ce;

function buildCases(): Uint32Array {
  const edge = [0, 1, 2, 0x7fffffff, 0x80000000, 0xfffffffe, 0xffffffff];
  const cases: number[] = [];
  // Edge combinations.
  for (const x of edge)
    for (const s of [0, 1, 0xffffffff])
      for (const axis of [0, 8, 0xffffffff]) cases.push(x, x ^ 0x55555555, s, axis);
  // A deterministic pseudo-random grid (generated with the TS hash itself —
  // any values work; these exercise typical magnitudes).
  for (let i = 0; i < 4096; i++) {
    const [a, b, c, d] = pcg4d(i, 0x1234, 0x5678, 0x9abc);
    cases.push(a % 4096, b % 4096, c % 65536, d % 1024);
  }
  return new Uint32Array(cases);
}

function oracle(cases: Uint32Array, seed: number): Uint32Array {
  const seedMix = pcg4d(seed, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35)[0];
  const out = new Uint32Array((cases.length / 4) * 2);
  const f32 = new Float32Array(1);
  const bits = new Uint32Array(f32.buffer);
  for (let i = 0; i < cases.length / 4; i++) {
    const lane = pcg4d(
      cases[i * 4]!,
      cases[i * 4 + 1]!,
      cases[i * 4 + 2]!,
      (cases[i * 4 + 3]! ^ seedMix) >>> 0,
    )[0];
    f32[0] = u32ToUnitF32(lane);
    out[i * 2] = lane;
    out[i * 2 + 1] = bits[0]!;
  }
  return out;
}

export async function runP1(ctx: DeviceContext, report: Reporter): Promise<boolean> {
  const cases = buildCases();
  const caseCount = cases.length / 4;
  const expected = oracle(cases, SEED);

  const module = ctx.device.createShaderModule({ code: samplingWgsl + '\n' + kernelWgsl });
  const pipeline = ctx.device.createComputePipeline({
    layout: 'auto',
    compute: { module, entryPoint: 'main' },
  });

  const caseBuffer = createBufferWithData(ctx, cases, GPUBufferUsage.STORAGE);
  const outputBuffer = createZeroBuffer(
    ctx,
    caseCount * 8,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  );
  const seedBuffer = createBufferWithData(ctx, new Uint32Array([SEED]), GPUBufferUsage.UNIFORM);

  const bindGroup = ctx.device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: caseBuffer } },
      { binding: 1, resource: { buffer: outputBuffer } },
      { binding: 2, resource: { buffer: seedBuffer } },
    ],
  });

  const encoder = ctx.device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindGroup);
  pass.dispatchWorkgroups(Math.ceil(caseCount / 64));
  pass.end();
  ctx.device.queue.submit([encoder.finish()]);

  const actual = await readbackU32(ctx, outputBuffer, caseCount * 8);
  const mismatch = firstMismatch(actual, expected);
  report.log({
    probe: 'P1',
    case: 'sampling mirror bit-exactness',
    params: { cases: caseCount, seed: SEED },
    numbers:
      mismatch === -1
        ? { result: 'PASS (bit-identical)' }
        : {
            result: 'FAIL',
            firstMismatchWord: mismatch,
            gpu: actual[mismatch]!,
            cpu: expected[mismatch]!,
          },
  });
  return mismatch === -1;
}
