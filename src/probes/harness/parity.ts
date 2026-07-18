// The twin-parity runner (design/06): domain modules export mirror-test
// manifests — function, tier, input grid, CPU-computed expectations — and
// this one generic runner executes them all on the GPU and compares per
// tier. Discipline: output buffers poisoned with NaN before every run (a
// no-op'd dispatch must fail loudly, never inherit plausibility), error
// surfacing stays on (device.ts).

import { assembleShader } from '../../engine/assemble';
import { createBufferWithData, createZeroBuffer, readbackU32 } from './buffers';
import type { DeviceContext } from '../../engine/device';
import type { Reporter } from './report';

export type MirrorTier = 'exact' | 'ulp' | 'relative';

export interface MirrorTable {
  /** Binding index within @group(1), the library's table group. */
  readonly binding: number;
  readonly data: Float32Array;
}

export interface MirrorCase {
  readonly name: string;
  readonly tier: MirrorTier;
  /** Relative-tier gate: pass iff |gpu − cpu| ≤ tolerance · max(|cpu|, 1). */
  readonly tolerance?: number;
  /** Ulp-tier gate: pass iff every value is within this many f32 ulps of the
   * (f32-representable) CPU truth. */
  readonly maxUlpBound?: number;
  /** WGSL defining `fn apply(base: u32)` which reads its case's inputs from
   * `parity_in[base + j]` and writes results to `parity_out[base_out + j]`
   * via the provided `emit(base_out, j, value)`-style direct stores — see
   * wrapperKernel. Signature: `fn apply(in_base: u32, out_base: u32)`. */
  readonly wgslApply: string;
  /** vec4s of input per case (default 1). */
  readonly inputStride?: number;
  /** vec4s of output per case (default 1). */
  readonly outputStride?: number;
  /** n·inputStride × vec4 packed inputs. */
  readonly inputs: Float32Array;
  /** n·outputStride × vec4 packed CPU truths (f64; exact/ulp-tier values must
   * already be f32-representable — the f32-specified functions guarantee
   * this). */
  readonly expected: Float64Array;
  /** Tables this case's `apply` statically uses — exactly those, since the
   * auto pipeline layout only contains referenced bindings. */
  readonly tables?: readonly MirrorTable[];
}

export interface MirrorSuite {
  readonly id: string;
  /** Library snippets prepended to every case's wrapper kernel. */
  readonly library: readonly string[];
  readonly cases: readonly MirrorCase[];
}

const NAN_POISON = 0x7fc00000;

function wrapperKernel(wgslApply: string, inputStride: number, outputStride: number): string {
  return `
@group(0) @binding(0) var<storage, read> parity_in: array<vec4f>;
@group(0) @binding(1) var<storage, read_write> parity_out: array<vec4f>;

${wgslApply}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i * ${inputStride}u >= arrayLength(&parity_in)) { return; }
  apply(i * ${inputStride}u, i * ${outputStride}u);
}
`;
}

/** Ulp distance between two finite f32 bit patterns (same-sign monotone map). */
function ulpDistance(aBits: number, bBits: number): number {
  const order = (bits: number) =>
    bits & 0x80000000 ? 0x80000000 - (bits & 0x7fffffff) : bits + 0x80000000;
  return Math.abs(order(aBits) - order(bBits));
}

export async function runMirrorSuite(
  ctx: DeviceContext,
  report: Reporter,
  suite: MirrorSuite,
): Promise<boolean> {
  let allPass = true;
  for (const testCase of suite.cases) {
    const inputStride = testCase.inputStride ?? 1;
    const outputStride = testCase.outputStride ?? 1;
    const n = testCase.inputs.length / 4 / inputStride;
    const module = ctx.device.createShaderModule({
      code: assembleShader([
        ...suite.library,
        wrapperKernel(testCase.wgslApply, inputStride, outputStride),
      ]),
    });
    const pipeline = ctx.device.createComputePipeline({
      layout: 'auto',
      compute: { module, entryPoint: 'main' },
    });

    const outputWords = n * outputStride * 4;
    const inputBuffer = createBufferWithData(ctx, testCase.inputs, GPUBufferUsage.STORAGE);
    const outputBuffer = createZeroBuffer(
      ctx,
      outputWords * 4,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    );
    // Poison: a broken variant must read back NaN, never stale zeros.
    ctx.device.queue.writeBuffer(
      outputBuffer,
      0,
      new Uint32Array(outputWords).fill(NAN_POISON).buffer,
    );

    const bindGroup0 = ctx.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: inputBuffer } },
        { binding: 1, resource: { buffer: outputBuffer } },
      ],
    });
    let bindGroup1: GPUBindGroup | null = null;
    if (testCase.tables && testCase.tables.length > 0) {
      bindGroup1 = ctx.device.createBindGroup({
        layout: pipeline.getBindGroupLayout(1),
        entries: testCase.tables.map((table) => ({
          binding: table.binding,
          resource: { buffer: createBufferWithData(ctx, table.data, GPUBufferUsage.STORAGE) },
        })),
      });
    }

    const encoder = ctx.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup0);
    if (bindGroup1) pass.setBindGroup(1, bindGroup1);
    pass.dispatchWorkgroups(Math.ceil(n / 64));
    pass.end();
    ctx.device.queue.submit([encoder.finish()]);

    const actualBits = await readbackU32(ctx, outputBuffer, outputWords * 4);
    const actual = new Float32Array(actualBits.buffer);

    let mismatches = 0;
    let firstMismatch = -1;
    let maxUlp = 0;
    let maxRel = 0;
    const expectedF32 = new Float32Array(1);
    const expectedBits = new Uint32Array(expectedF32.buffer);
    for (let i = 0; i < outputWords; i++) {
      const cpu = testCase.expected[i]!;
      const gpu = actual[i]!;
      if (testCase.tier === 'exact' || testCase.tier === 'ulp') {
        expectedF32[0] = cpu;
        if (actualBits[i]! !== expectedBits[0]!) {
          const ulp = ulpDistance(actualBits[i]!, expectedBits[0]!);
          maxUlp = Math.max(maxUlp, ulp);
          if (testCase.tier === 'exact' || ulp > (testCase.maxUlpBound ?? 0)) {
            mismatches++;
            if (firstMismatch < 0) firstMismatch = i;
          }
        }
      } else {
        const err = Math.abs(gpu - cpu) / Math.max(Math.abs(cpu), 1);
        maxRel = Math.max(maxRel, err);
        if (!(err <= (testCase.tolerance ?? 1e-5))) {
          mismatches++;
          if (firstMismatch < 0) firstMismatch = i;
        }
      }
    }

    const pass_ = mismatches === 0;
    allPass &&= pass_;
    report.log({
      probe: suite.id,
      case: testCase.name,
      params: { cases: n, tier: testCase.tier },
      numbers:
        testCase.tier === 'exact'
          ? pass_
            ? { result: 'PASS (bit-identical)' }
            : { result: 'FAIL', mismatches, firstIndex: firstMismatch, maxUlp }
          : testCase.tier === 'ulp'
            ? pass_
              ? { result: `PASS (≤${testCase.maxUlpBound ?? 0} ulp)`, maxUlp }
              : { result: 'FAIL', mismatches, firstIndex: firstMismatch, maxUlp }
            : pass_
              ? { result: 'PASS', maxRel }
              : { result: 'FAIL', mismatches, firstIndex: firstMismatch, maxRel },
    });
  }
  return allPass;
}
