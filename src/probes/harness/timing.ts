// Timing per the methodology rules of docs/design/02-platform-probes.md:
// aggregate-K regions, two clocks (wall clock always; timestamp-query when
// present), warmup then medians. Chrome quantizes timestamps to 100 µs, so no
// single measurement is meaningful — callers size K so regions total >= ~10 ms.

import type { DeviceContext } from '../../engine/device';

export interface TimedResult {
  /** Median wall-clock ms per repetition (submit -> onSubmittedWorkDone). */
  readonly wallMs: number;
  readonly wallMinMs: number;
  readonly wallMaxMs: number;
  /** Median GPU-timestamp ms per repetition, when the feature exists. */
  readonly gpuMs?: number;
  readonly reps: number;
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export interface PassTimer {
  /** timestampWrites descriptor for a compute pass, or undefined without the feature. */
  passDescriptor(): GPUComputePassDescriptor;
  /** Encode resolution of the queries; call after the last timed pass. */
  resolve(encoder: GPUCommandEncoder): void;
  /** Read back elapsed ms across all timed passes of the last submission. */
  read(): Promise<number | undefined>;
}

export function createPassTimer(ctx: DeviceContext, maxPasses: number): PassTimer {
  if (!ctx.hasTimestamps) {
    return {
      passDescriptor: () => ({}),
      resolve: () => {},
      read: () => Promise.resolve(undefined),
    };
  }
  // Query sets are capped at 4096 queries by the spec. Beyond 2048 timed
  // passes we hand out plain passes instead of failing — the wall clock is
  // the primary instrument; timestamps are the cross-check where they fit.
  const capacity = Math.min(maxPasses * 2, 4096);
  const querySet = ctx.device.createQuerySet({ type: 'timestamp', count: capacity });
  const resolveBuffer = ctx.device.createBuffer({
    size: capacity * 8,
    usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
  });
  const readBuffer = ctx.device.createBuffer({
    size: capacity * 8,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  let used = 0;
  return {
    passDescriptor() {
      if (used + 2 > capacity) return {};
      const base = used;
      used += 2;
      return {
        timestampWrites: {
          querySet,
          beginningOfPassWriteIndex: base,
          endOfPassWriteIndex: base + 1,
        },
      };
    },
    resolve(encoder) {
      if (used === 0) return;
      encoder.resolveQuerySet(querySet, 0, used, resolveBuffer, 0);
      encoder.copyBufferToBuffer(resolveBuffer, 0, readBuffer, 0, used * 8);
    },
    async read() {
      if (used === 0) return undefined;
      await readBuffer.mapAsync(GPUMapMode.READ);
      const stamps = new BigUint64Array(readBuffer.getMappedRange().slice(0));
      readBuffer.unmap();
      let totalNs = 0n;
      for (let i = 0; i + 1 < used; i += 2) totalNs += stamps[i + 1]! - stamps[i]!;
      used = 0;
      return Number(totalNs) / 1e6;
    },
  };
}

/**
 * Run one measured region several times: warmup runs discarded, then `reps`
 * timed runs. `encode` records the whole region (typically K repetitions of
 * the thing under test) into one submission.
 */
export async function timeSubmissions(
  ctx: DeviceContext,
  encode: (encoder: GPUCommandEncoder, timer: PassTimer) => void,
  options: { warmup?: number; reps?: number; maxPasses?: number } = {},
): Promise<TimedResult> {
  const { warmup = 2, reps = 5, maxPasses = 8192 } = options;
  const timer = createPassTimer(ctx, maxPasses);
  const wall: number[] = [];
  const gpu: number[] = [];

  for (let run = 0; run < warmup + reps; run++) {
    const encoder = ctx.device.createCommandEncoder();
    encode(encoder, timer);
    timer.resolve(encoder);
    const commands = encoder.finish();
    const start = performance.now();
    ctx.device.queue.submit([commands]);
    await ctx.device.queue.onSubmittedWorkDone();
    const elapsed = performance.now() - start;
    const gpuMs = await timer.read();
    if (run >= warmup) {
      wall.push(elapsed);
      if (gpuMs !== undefined) gpu.push(gpuMs);
    }
  }

  const result: TimedResult = {
    wallMs: median(wall),
    wallMinMs: Math.min(...wall),
    wallMaxMs: Math.max(...wall),
    reps,
    ...(gpu.length > 0 ? { gpuMs: median(gpu) } : {}),
  };
  return result;
}
