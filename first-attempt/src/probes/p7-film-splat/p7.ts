// P7 — the film-splat idiom probe (design/09, decision 3; commissioned with
// a registered decision rule). Every candidate accumulates identical splat
// streams into a 256×256×3 film:
//
//   unsafe    — plain read-add-store (PT's owned-pixel write): the baseline
//               that prices the pattern minus atomicity and measures how
//               much a race actually loses.
//   cas-f32   — bitcast CAS-loop float add (exact f32, retries).
//   fixed-u32 — fixed-point quanta by atomicAdd + per-wave resolve (no
//               retry; order-independent, so bit-reproducible).
//   fixed-sg  — fixed-u32 with subgroup pre-aggregation (feature-gated).
//
// Workloads: pcg4d-generated uniform and hotspot(p) streams (a CPU oracle
// accumulates the same stream in f64), plus the REPLAYED stream — real
// splats recorded from the CPU reference light tracer on cornell-glass, so
// "realistic contention" is measured, not modeled. Measured per row:
// throughput (aggregate-K, medians), correctness vs the f64 oracle,
// determinism (bytewise diff of two identical runs), and for fixed point an
// error/overflow-headroom sweep over the quantum scale.

import kernelWgsl from './p7.wgsl?raw';
import subgroupWgsl from './p7-subgroup.wgsl?raw';
import geometryJson from '../../../../data/cornell-box/geometry.json?raw';
import reflectanceCsv from '../../../../data/cornell-box/reflectance.csv?raw';
import lightEmissionCsv from '../../../../data/cornell-box/light-emission.csv?raw';
import cameraJson from '../../../../data/cornell-box/camera.json?raw';
import cieCsv from '../../../../data/cie/CIE_xyz_1931_2deg.csv?raw';
import { PinholeCamera } from '../../endpoints';
import { buildCornellBox, traceLightPath } from '../../reference';
import { HashProvider, SampleStream, pcg4d } from '../../sampling';
import {
  parseCieCsv,
  pathWavelengths,
  uniformDistribution,
  wavelengthPdfSum,
  xyzContribution,
} from '../../spectral';
import type { DeviceContext } from '../../engine/device';
import {
  createBufferWithData,
  createZeroBuffer,
  firstMismatch,
  readbackU32,
} from '../harness/buffers';
import { createSharedLayout } from '../harness/layout';
import { timeSubmissions } from '../harness/timing';
import type { Reporter } from '../harness/report';

const FILM = 256;
const NUM_PIXELS = FILM * FILM;
const CHANNELS = NUM_PIXELS * 3;
const N_SYNTH = 1 << 20;
const WG = 256;
/** Default quantum scale for correctness rows; the sweep varies it. */
const DEFAULT_SCALE = 2 ** 12;
const HOT_PIXEL = (FILM / 2) * FILM + FILM / 2;
/** Replayed-stream identity: one wave at FILM², the LT gate's depth. */
const REPLAY_SEED = 9007;
const REPLAY_DEPTH = 16;

interface Workload {
  readonly name: string;
  /** n × (pixel u32, x f32-bits, y, z). */
  readonly data: Uint32Array;
  readonly n: number;
  /** f64 accumulation of the same stream — the correctness oracle. */
  readonly oracle: Float64Array;
  /** Largest per-channel accumulated value — the overflow-headroom input. */
  readonly maxAccum: number;
}

function finishWorkload(name: string, data: Uint32Array, n: number): Workload {
  const values = new Float32Array(data.buffer);
  const oracle = new Float64Array(CHANNELS);
  for (let i = 0; i < n; i++) {
    const base = data[i * 4]! * 3;
    for (let c = 0; c < 3; c++) {
      oracle[base + c] = oracle[base + c]! + values[i * 4 + 1 + c]!;
    }
  }
  let maxAccum = 0;
  for (let i = 0; i < CHANNELS; i++) maxAccum = Math.max(maxAccum, oracle[i]!);
  return { name, data, n, oracle, maxAccum };
}

/** Synthetic stream: hotFraction of splats hit one pixel (the pathological
 * cache line), the rest are uniform; values uniform in [0,1). pcg4d keyed by
 * splat index — regenerable anywhere, deviceless. */
function synthWorkload(name: string, hotFraction: number): Workload {
  const data = new Uint32Array(N_SYNTH * 4);
  const values = new Float32Array(data.buffer);
  for (let i = 0; i < N_SYNTH; i++) {
    const a = pcg4d(i, 0x50a7, 0x1f2e, 0x9db3);
    const b = pcg4d(i, 0x3c6e, 0xf00d, 0x77aa);
    const hot = a[0]! / 2 ** 32 < hotFraction;
    data[i * 4] = hot ? HOT_PIXEL : a[1]! % NUM_PIXELS;
    values[i * 4 + 1] = a[2]! / 2 ** 32;
    values[i * 4 + 2] = a[3]! / 2 ** 32;
    values[i * 4 + 3] = b[0]! / 2 ** 32;
  }
  return finishWorkload(name, data, N_SYNTH);
}

/** The replayed stream: one wave of the CPU reference light tracer on
 * cornell-glass at FILM², each splat converted through the identical
 * wavelength-pdf + CIE path the renderer uses. Realistic contention —
 * including whatever caustic hotspot the glass actually produces. */
function replayedWorkload(): Workload {
  const { scene, camera: spec } = buildCornellBox(
    { geometryJson, reflectanceCsv, lightEmissionCsv, cameraJson },
    { spheres: true, glass: true },
  );
  const camera = new PinholeCamera(spec);
  const observer = parseCieCsv(cieCsv);
  const flat: number[] = [];
  for (let slotY = 0; slotY < FILM; slotY++) {
    for (let slotX = 0; slotX < FILM; slotX++) {
      const key = { pixelX: slotX, pixelY: slotY, sampleIndex: 0, seed: REPLAY_SEED };
      const stream = new SampleStream(new HashProvider(key));
      const wavelengthU = stream.wavelength();
      const lambdas = pathWavelengths(wavelengthU);
      const pdfSum = wavelengthPdfSum(uniformDistribution, wavelengthU);
      const splats = traceLightPath(scene, camera, stream, lambdas, REPLAY_DEPTH, FILM, FILM);
      for (const splat of splats) {
        const weighted: [number, number, number, number] = [
          splat.value[0] / pdfSum,
          splat.value[1] / pdfSum,
          splat.value[2] / pdfSum,
          splat.value[3] / pdfSum,
        ];
        const [x, y, z] = xyzContribution(observer, lambdas, weighted);
        flat.push(splat.pixelY * FILM + splat.pixelX, x, y, z);
      }
    }
  }
  const n = flat.length / 4;
  const data = new Uint32Array(n * 4);
  const values = new Float32Array(data.buffer);
  for (let i = 0; i < n; i++) {
    data[i * 4] = flat[i * 4]!;
    values[i * 4 + 1] = flat[i * 4 + 1]!;
    values[i * 4 + 2] = flat[i * 4 + 2]!;
    values[i * 4 + 3] = flat[i * 4 + 3]!;
  }
  return finishWorkload('replayed cornell-glass', data, n);
}

interface Comparison {
  readonly meanRel: number;
  readonly maxRel: number;
  /** Fraction of the oracle's total mass the GPU lost (unsafe's headline). */
  readonly lostFrac: number;
}

function compareToOracle(result: Float32Array, oracle: Float64Array): Comparison {
  let relSum = 0;
  let count = 0;
  let maxRel = 0;
  let gpuSum = 0;
  let oracleSum = 0;
  for (let i = 0; i < CHANNELS; i++) {
    const o = oracle[i]!;
    const g = result[i]!;
    gpuSum += g;
    oracleSum += o;
    if (o > 1e-12) {
      const rel = Math.abs(g - o) / o;
      relSum += rel;
      count++;
      if (rel > maxRel) maxRel = rel;
    }
  }
  return {
    meanRel: relSum / Math.max(1, count),
    maxRel,
    lostFrac: (oracleSum - gpuSum) / oracleSum,
  };
}

export async function runP7(ctx: DeviceContext, report: Reporter): Promise<boolean> {
  report.note('P7: generating streams (replayed = one CPU LT wave on cornell-glass at 256²)…');
  const workloads: Workload[] = [
    synthWorkload('uniform', 0),
    synthWorkload('hotspot 1%', 0.01),
    synthWorkload('hotspot 10%', 0.1),
    synthWorkload('hotspot 50%', 0.5),
    synthWorkload('hotspot 100%', 1.0),
    replayedWorkload(),
  ];
  const maxN = Math.max(...workloads.map((w) => w.n));

  const module = ctx.device.createShaderModule({ code: kernelWgsl });
  const layout = createSharedLayout(ctx, ['storage', 'storage', 'storage', 'uniform']);
  const make = (entryPoint: string, mod: GPUShaderModule = module) =>
    ctx.device.createComputePipeline({
      layout: layout.pipelineLayout,
      compute: { module: mod, entryPoint },
    });
  const resetU32 = make('reset_u32');
  const resetF32 = make('reset_f32');
  const unsafeAdd = make('unsafe_add');
  const casF32 = make('cas_f32');
  const fixedU32 = make('fixed_u32');
  const resolveFixed = make('resolve_fixed');
  const fixedSubgroup = ctx.hasSubgroups
    ? make('fixed_subgroup', ctx.device.createShaderModule({ code: subgroupWgsl }))
    : null;

  const splatBuffer = createZeroBuffer(ctx, maxN * 16, GPUBufferUsage.STORAGE);
  const filmU32 = createZeroBuffer(
    ctx,
    CHANNELS * 4,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  );
  const filmF32 = createZeroBuffer(
    ctx,
    CHANNELS * 4,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  );
  const paramsBuffer = createBufferWithData(
    ctx,
    new Uint32Array([0, 0, 0, 0]),
    GPUBufferUsage.UNIFORM,
  );
  const bindGroup = layout.bindGroup([splatBuffer, filmU32, filmF32, paramsBuffer]);
  const channelGroups = Math.ceil(CHANNELS / WG);

  function writeParams(n: number, scale: number): void {
    const bytes = new ArrayBuffer(16);
    const view = new DataView(bytes);
    view.setUint32(0, n, true);
    view.setFloat32(4, scale, true);
    ctx.device.queue.writeBuffer(paramsBuffer, 0, bytes);
  }

  function pass(encoder: GPUCommandEncoder, pipeline: GPUComputePipeline, groups: number): void {
    const p = encoder.beginComputePass();
    p.setPipeline(pipeline);
    p.setBindGroup(0, bindGroup);
    p.dispatchWorkgroups(groups);
    p.end();
  }

  interface Candidate {
    readonly name: string;
    /** Which buffer the accumulated film lands in (f32 view either way:
     * cas's u32 bits ARE f32 bits). */
    readonly resultBuffer: GPUBuffer;
    readonly gated: boolean;
    encodeWave(encoder: GPUCommandEncoder, n: number): void;
  }
  const candidates: Candidate[] = [
    {
      name: 'unsafe',
      resultBuffer: filmF32,
      gated: false, // expected to lose updates — the baseline, not a candidate
      encodeWave: (e, n) => pass(e, unsafeAdd, Math.ceil(n / WG)),
    },
    {
      name: 'cas-f32',
      resultBuffer: filmU32,
      gated: true,
      encodeWave: (e, n) => pass(e, casF32, Math.ceil(n / WG)),
    },
    {
      name: 'fixed-u32',
      resultBuffer: filmF32,
      gated: true,
      encodeWave: (e, n) => {
        pass(e, fixedU32, Math.ceil(n / WG));
        pass(e, resolveFixed, channelGroups); // the per-wave resolve, priced in
      },
    },
    ...(fixedSubgroup
      ? [
          {
            name: 'fixed-sg',
            resultBuffer: filmF32,
            gated: true,
            encodeWave: (e: GPUCommandEncoder, n: number) => {
              pass(e, fixedSubgroup, Math.ceil(n / WG));
              pass(e, resolveFixed, channelGroups);
            },
          },
        ]
      : []),
  ];

  /** One wave from zero: reset, accumulate(+resolve), read the film back.
   * Returns raw bytes (the determinism comparand) and rough wall ms. */
  async function runOnce(
    candidate: Candidate,
    n: number,
  ): Promise<{ raw: Uint32Array; ms: number }> {
    const encoder = ctx.device.createCommandEncoder();
    pass(encoder, resetU32, channelGroups);
    pass(encoder, resetF32, channelGroups);
    candidate.encodeWave(encoder, n);
    const start = performance.now();
    ctx.device.queue.submit([encoder.finish()]);
    await ctx.device.queue.onSubmittedWorkDone();
    const ms = performance.now() - start;
    const raw = await readbackU32(ctx, candidate.resultBuffer, CHANNELS * 4);
    return { raw, ms };
  }

  let allPassed = true;

  for (const workload of workloads) {
    ctx.device.queue.writeBuffer(
      splatBuffer,
      0,
      workload.data.buffer,
      workload.data.byteOffset,
      workload.data.byteLength,
    );
    writeParams(workload.n, DEFAULT_SCALE);

    for (const candidate of candidates) {
      // Correctness + determinism: two identical single waves from zero.
      const first = await runOnce(candidate, workload.n);
      const second = await runOnce(candidate, workload.n);
      const deterministic = firstMismatch(first.raw, second.raw) === -1;
      const comparison = compareToOracle(new Float32Array(first.raw.buffer), workload.oracle);
      const pass_ = candidate.gated ? comparison.meanRel < 1e-2 : true;
      allPassed &&= pass_;
      if (candidate.name === 'fixed-u32' || candidate.name === 'fixed-sg') {
        allPassed &&= deterministic;
      }

      // Throughput: K waves per submission (K smaller where contention makes
      // waves slow), median of 5 after warmup — the design/02 rules. Skipped
      // if a single wave already exceeds the patience budget.
      const hot = workload.name.includes('50%') || workload.name.includes('100%');
      const K = hot ? 4 : 16;
      let usPerWave: number | string = 'skipped >1.5s/wave';
      let msplats: number | string = '-';
      if (first.ms < 1500) {
        const timed = await timeSubmissions(ctx, (encoder) => {
          for (let k = 0; k < K; k++) candidate.encodeWave(encoder, workload.n);
        });
        usPerWave = (timed.wallMs / K) * 1000;
        msplats = workload.n / ((timed.wallMs / K) * 1000);
      }
      report.log({
        probe: 'P7',
        case: `${candidate.name} / ${workload.name}`,
        params: { n: workload.n, scale: candidate.name.startsWith('fixed') ? DEFAULT_SCALE : '-' },
        numbers: {
          correctness: candidate.gated ? (pass_ ? 'PASS' : 'FAIL') : 'baseline',
          meanRel: comparison.meanRel,
          maxRel: comparison.maxRel,
          lostFrac: comparison.lostFrac,
          deterministic: deterministic ? 'yes' : 'NO',
          usPerWave,
          msplatsPerSec: msplats,
        },
      });
    }
  }

  // The quantum-scale sweep (fixed-u32 on the two headroom-interesting
  // streams): quantization error vs overflow headroom, the analysis the
  // scale choice must cite. Headroom = capacity / hottest channel's quanta
  // per wave; the per-wave resolve makes one wave the whole exposure.
  for (const workload of [workloads[5]!, workloads[4]!]) {
    ctx.device.queue.writeBuffer(
      splatBuffer,
      0,
      workload.data.buffer,
      workload.data.byteOffset,
      workload.data.byteLength,
    );
    for (const scale of [2 ** 12, 2 ** 16, 2 ** 20, 2 ** 24]) {
      writeParams(workload.n, scale);
      const fixed = candidates.find((c) => c.name === 'fixed-u32')!;
      const { raw } = await runOnce(fixed, workload.n);
      const comparison = compareToOracle(new Float32Array(raw.buffer), workload.oracle);
      const headroom = (2 ** 32 - 1) / (workload.maxAccum * scale);
      report.log({
        probe: 'P7',
        case: `scale sweep / ${workload.name}`,
        params: { scale, maxAccum: workload.maxAccum.toExponential(3) },
        numbers: {
          meanRel: comparison.meanRel,
          maxRel: comparison.maxRel,
          headroomX: headroom,
          overflow: headroom < 1 ? 'PREDICTED+' : 'no',
        },
      });
    }
  }

  return allPassed;
}
