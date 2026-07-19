// P5c — the optimization ladder: why is the wavefront slow, rung by rung.
//   ref  megakernel (P5b's, re-timed for same-session comparability)
//   R0   P5b wavefront as-is (13 passes/bounce)
//   R1   + the 8 material dispatches share one compute pass
//   R2   classification-at-production (no classify pass, no live queue;
//        4 passes/bounce, double-buffered per-class queues)
//   R3   + hybrid×2 record layout (P4's result applied to the loop)
//   R4   + subgroup-aggregated appends (only if the 'subgroups' feature exists)
// Every rung is verified against the SAME CPU oracle as P5b at small N, and
// against the megakernel's full-N output. Config: 8-way, survival 0.8.

import samplingWgsl from '../../sampling/sampling.wgsl?raw';
import p5bWgsl from '../p5b-realistic-divergence/p5b.wgsl?raw';
import fusedWgsl from './p5c-fused.wgsl?raw';
import fusedSubWgsl from './p5c-fused-sub.wgsl?raw';
import { oracle, thresholdOf, type Config } from '../p5b-realistic-divergence/p5b';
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
const SMALL = 4096;
const BOUNCES = 8;
const WG = 128;
const CONFIG: Config = { nway: 8, survival: 0.8 };

type Encode = (encoder: GPUCommandEncoder, itemCount: number) => void;

export async function runP5c(ctx: DeviceContext, report: Reporter): Promise<boolean> {
  // ---- P5b architecture (reference megakernel + rungs 0-1) ----
  const p5bModule = ctx.device.createShaderModule({ code: samplingWgsl + '\n' + p5bWgsl });
  const p5bMain = createSharedLayout(ctx, [
    'storage',
    'storage',
    'storage',
    'storage',
    'storage',
    'storage',
    'uniform',
  ]);
  const indirectLayout = createSharedLayout(ctx, ['storage']);
  const p5bSetupLayout = ctx.device.createPipelineLayout({
    bindGroupLayouts: [p5bMain.bindGroupLayout, indirectLayout.bindGroupLayout],
  });
  const makeB = (entryPoint: string, layout: GPUPipelineLayout = p5bMain.pipelineLayout) =>
    ctx.device.createComputePipeline({ layout, compute: { module: p5bModule, entryPoint } });
  const bp = {
    init: makeB('init'),
    mega: makeB('mega'),
    reset: makeB('b_reset'),
    setupClassify: makeB('b_setup_classify', p5bSetupLayout),
    classify: makeB('b_classify'),
    setupMats: makeB('b_setup_mats', p5bSetupLayout),
    mats: Array.from({ length: 8 }, (_, c) => makeB(`mat${c}`)),
    advance: makeB('b_advance'),
  };

  const bRecords = createZeroBuffer(ctx, N * 64, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const bLiveItems = createZeroBuffer(ctx, 2 * N * 4, GPUBufferUsage.STORAGE);
  const bLiveCounts = createZeroBuffer(ctx, 8, GPUBufferUsage.STORAGE);
  const bMatItems = createZeroBuffer(ctx, 8 * N * 4, GPUBufferUsage.STORAGE);
  const bMatCounts = createZeroBuffer(ctx, 32, GPUBufferUsage.STORAGE);
  const bBounce = createZeroBuffer(ctx, 4, GPUBufferUsage.STORAGE);
  const bParams = createBufferWithData(
    ctx,
    new Uint32Array([N, 0, BOUNCES, 8]),
    GPUBufferUsage.UNIFORM,
  );
  const bIndirect = createZeroBuffer(ctx, 144, GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT);
  const bBind = p5bMain.bindGroup([
    bRecords,
    bLiveItems,
    bLiveCounts,
    bMatItems,
    bMatCounts,
    bBounce,
    bParams,
  ]);
  const bIndirectBind = indirectLayout.bindGroup([bIndirect]);

  const bPass = (
    encoder: GPUCommandEncoder,
    body: (p: GPUComputePassEncoder) => void,
    withIndirect = false,
  ) => {
    const p = encoder.beginComputePass();
    p.setBindGroup(0, bBind);
    if (withIndirect) p.setBindGroup(1, bIndirectBind);
    body(p);
    p.end();
  };

  const encodeMega: Encode = (encoder, n) => {
    bPass(encoder, (p) => {
      p.setPipeline(bp.init);
      p.dispatchWorkgroups(Math.ceil((n * 4) / WG));
    });
    bPass(encoder, (p) => {
      p.setPipeline(bp.mega);
      p.dispatchWorkgroups(Math.ceil(n / WG));
    });
  };

  const encodeWavefrontB = (packedMats: boolean): Encode => {
    return (encoder, n) => {
      bPass(encoder, (p) => {
        p.setPipeline(bp.init);
        p.dispatchWorkgroups(Math.ceil((n * 4) / WG));
      });
      for (let bounce = 0; bounce < BOUNCES; bounce++) {
        bPass(encoder, (p) => {
          p.setPipeline(bp.reset);
          p.dispatchWorkgroups(1);
        });
        bPass(
          encoder,
          (p) => {
            p.setPipeline(bp.setupClassify);
            p.dispatchWorkgroups(1);
          },
          true,
        );
        bPass(encoder, (p) => {
          p.setPipeline(bp.classify);
          p.dispatchWorkgroupsIndirect(bIndirect, 0);
        });
        bPass(
          encoder,
          (p) => {
            p.setPipeline(bp.setupMats);
            p.dispatchWorkgroups(1);
          },
          true,
        );
        if (packedMats) {
          bPass(encoder, (p) => {
            for (let c = 0; c < 8; c++) {
              p.setPipeline(bp.mats[c]!);
              p.dispatchWorkgroupsIndirect(bIndirect, 16 * (c + 1));
            }
          });
        } else {
          for (let c = 0; c < 8; c++) {
            bPass(encoder, (p) => {
              p.setPipeline(bp.mats[c]!);
              p.dispatchWorkgroupsIndirect(bIndirect, 16 * (c + 1));
            });
          }
        }
        bPass(encoder, (p) => {
          p.setPipeline(bp.advance);
          p.dispatchWorkgroups(1);
        });
      }
    };
  };

  // ---- Fused architecture (rungs 2-4) ----
  const fMain = createSharedLayout(ctx, [
    'storage',
    'storage',
    'storage',
    'storage',
    'storage',
    'uniform',
  ]);
  const fSetupLayout = ctx.device.createPipelineLayout({
    bindGroupLayouts: [fMain.bindGroupLayout, indirectLayout.bindGroupLayout],
  });

  const fRecords0 = createZeroBuffer(ctx, N * 64, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const fRecords1 = createZeroBuffer(ctx, N * 32, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const fMatItems = createZeroBuffer(ctx, 16 * N * 4, GPUBufferUsage.STORAGE);
  const fMatCounts = createZeroBuffer(ctx, 64, GPUBufferUsage.STORAGE);
  const fBounce = createZeroBuffer(ctx, 4, GPUBufferUsage.STORAGE);
  const fParams = createBufferWithData(
    ctx,
    new Uint32Array([N, 0, BOUNCES, 8]),
    GPUBufferUsage.UNIFORM,
  );
  const fIndirect = createZeroBuffer(ctx, 128, GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT);
  const fBind = fMain.bindGroup([fRecords0, fRecords1, fMatItems, fMatCounts, fBounce, fParams]);
  const fIndirectBind = indirectLayout.bindGroup([fIndirect]);

  interface FusedPipelines {
    fReset: GPUComputePipeline;
    init: GPUComputePipeline;
    bReset: GPUComputePipeline;
    bSetup: GPUComputePipeline;
    mats: GPUComputePipeline[];
    advance: GPUComputePipeline;
  }

  const makeFused = (code: string, split: 0 | 1): FusedPipelines => {
    // WGSL directives must precede all declarations, so any `enable` in the
    // probe source is hoisted above the prepended sampling library.
    const directives = code.match(/^enable .*;$/gm) ?? [];
    const body = code.replace(/^enable .*;$/gm, '');
    const module = ctx.device.createShaderModule({
      code: directives.join('\n') + '\n' + samplingWgsl + '\n' + body,
    });
    const mk = (entryPoint: string, layout: GPUPipelineLayout = fMain.pipelineLayout) =>
      ctx.device.createComputePipeline({
        layout,
        compute: { module, entryPoint, constants: { SPLIT: split } },
      });
    return {
      fReset: mk('f_reset'),
      init: mk('init'),
      bReset: mk('b_reset'),
      bSetup: mk('b_setup', fSetupLayout),
      mats: Array.from({ length: 8 }, (_, c) => mk(`mat${c}`)),
      advance: mk('b_advance'),
    };
  };

  const encodeFused = (fp: FusedPipelines): Encode => {
    return (encoder, n) => {
      const fPass = (body: (p: GPUComputePassEncoder) => void, withIndirect = false) => {
        const p = encoder.beginComputePass();
        p.setBindGroup(0, fBind);
        if (withIndirect) p.setBindGroup(1, fIndirectBind);
        body(p);
        p.end();
      };
      fPass((p) => {
        p.setPipeline(fp.fReset);
        p.dispatchWorkgroups(1);
      });
      fPass((p) => {
        p.setPipeline(fp.init);
        p.dispatchWorkgroups(Math.ceil((n * 4) / WG));
      });
      for (let bounce = 0; bounce < BOUNCES; bounce++) {
        fPass((p) => {
          p.setPipeline(fp.bReset);
          p.dispatchWorkgroups(1);
        });
        fPass((p) => {
          p.setPipeline(fp.bSetup);
          p.dispatchWorkgroups(1);
        }, true);
        fPass((p) => {
          for (let c = 0; c < 8; c++) {
            p.setPipeline(fp.mats[c]!);
            p.dispatchWorkgroupsIndirect(fIndirect, 16 * c);
          }
        });
        fPass((p) => {
          p.setPipeline(fp.advance);
          p.dispatchWorkgroups(1);
        });
      }
    };
  };

  // ---- Shared measurement machinery ----
  const setParams = (itemCount: number) => {
    const values = new Uint32Array([itemCount, thresholdOf(CONFIG.survival), BOUNCES, CONFIG.nway]);
    ctx.device.queue.writeBuffer(bParams, 0, values);
    ctx.device.queue.writeBuffer(fParams, 0, values);
  };

  // Correctness runs poison every output buffer first: a variant whose
  // dispatches silently no-op must read back zeros, never a previous variant's
  // stale (and correct-looking) results. This bit us — R4's first run failed
  // to compile and "passed" on R3's leftovers; only the GPU-error log told.
  const submit = async (encode: Encode, itemCount: number) => {
    const encoder = ctx.device.createCommandEncoder();
    encoder.clearBuffer(bRecords);
    encoder.clearBuffer(fRecords0);
    encoder.clearBuffer(fRecords1);
    encode(encoder, itemCount);
    ctx.device.queue.submit([encoder.finish()]);
    await ctx.device.queue.onSubmittedWorkDone();
  };

  const readP5bRecords = (itemCount: number) => readbackU32(ctx, bRecords, itemCount * 64);
  const readFusedRecords = async (itemCount: number, split: 0 | 1): Promise<Uint32Array> => {
    if (split === 0) return readbackU32(ctx, fRecords0, itemCount * 64);
    const r0 = await readbackU32(ctx, fRecords0, itemCount * 32);
    const r1 = await readbackU32(ctx, fRecords1, itemCount * 32);
    const out = new Uint32Array(itemCount * 16);
    for (let i = 0; i < itemCount; i++) {
      out.set(r0.subarray(i * 8, i * 8 + 8), i * 16);
      out.set(r1.subarray(i * 8, i * 8 + 8), i * 16 + 8);
    }
    return out;
  };

  const fused0 = makeFused(fusedWgsl, 0);
  const fused1 = makeFused(fusedWgsl, 1);
  const fusedSub = ctx.hasSubgroups ? makeFused(fusedSubWgsl, 1) : undefined;

  interface Rung {
    name: string;
    encode: Encode;
    read: (itemCount: number) => Promise<Uint32Array>;
  }
  const rungs: Rung[] = [
    { name: 'R0 baseline (13-pass)', encode: encodeWavefrontB(false), read: readP5bRecords },
    { name: 'R1 packed mats pass', encode: encodeWavefrontB(true), read: readP5bRecords },
    {
      name: 'R2 fused classification',
      encode: encodeFused(fused0),
      read: (n) => readFusedRecords(n, 0),
    },
    {
      name: 'R3 + hybrid layout',
      encode: encodeFused(fused1),
      read: (n) => readFusedRecords(n, 1),
    },
    ...(fusedSub
      ? [
          {
            name: 'R4 + subgroup append',
            encode: encodeFused(fusedSub),
            read: (n: number) => readFusedRecords(n, 1),
          },
        ]
      : []),
  ];
  if (!fusedSub) {
    report.note('P5c: subgroups feature unavailable — R4 skipped.');
  }

  // Reference megakernel: correctness anchor and timing baseline.
  let allPassed = true;
  const K = 4;
  setParams(SMALL);
  const expectedSmall = oracle(SMALL, CONFIG);
  await submit(encodeMega, SMALL);
  const megaSmall = await readP5bRecords(SMALL);
  allPassed &&= firstMismatch(megaSmall, expectedSmall) === -1;

  setParams(N);
  await submit(encodeMega, N);
  const megaFull = await readP5bRecords(N);
  const tMega = await timeSubmissions(ctx, (e) => {
    for (let i = 0; i < K; i++) encodeMega(e, N);
  });
  const megaMs = tMega.wallMs / K;
  report.log({
    probe: 'P5c',
    case: 'reference megakernel',
    params: { items: N, ...CONFIG, bounces: BOUNCES },
    numbers: { msPerFrame: megaMs },
  });

  for (const rung of rungs) {
    setParams(SMALL);
    await submit(rung.encode, SMALL);
    const small = await rung.read(SMALL);
    const oracleOk = firstMismatch(small, expectedSmall) === -1;

    setParams(N);
    await submit(rung.encode, N);
    const full = await rung.read(N);
    const agreeOk = firstMismatch(full, megaFull) === -1;
    allPassed &&= oracleOk && agreeOk;

    const t = await timeSubmissions(ctx, (e) => {
      for (let i = 0; i < K; i++) rung.encode(e, N);
    });
    report.log({
      probe: 'P5c',
      case: rung.name,
      params: { items: N, ...CONFIG, bounces: BOUNCES },
      numbers: {
        correctness: oracleOk && agreeOk ? 'PASS' : `FAIL oracle=${oracleOk} agree=${agreeOk}`,
        msPerFrame: t.wallMs / K,
        ratioVsMega: t.wallMs / K / megaMs,
      },
    });
  }
  return allPassed;
}
