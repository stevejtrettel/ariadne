// The R-ladder probe — experiments 001 and 002's instrument. Correctness
// first (the 000 discipline): R1 and R2 must statistically match R0, the
// verified anchor (R0 itself is verified against the CPU reference by
// experiment 005; films are compared on same-seed waves, so agreement is
// arithmetic-scale, not MC-scale). Then timing: ms per 1-spp wave, median of
// repeated waves after warmup, across the depth sweep and both layouts.

import cameraJson from '../../../../data/cornell-box/camera.json?raw';
import geometryJson from '../../../../data/cornell-box/geometry.json?raw';
import lightEmissionCsv from '../../../../data/cornell-box/light-emission.csv?raw';
import reflectanceCsv from '../../../../data/cornell-box/reflectance.csv?raw';
import cieCsv from '../../../../data/cie/CIE_xyz_1931_2deg.csv?raw';

import type { DeviceContext } from '../../engine/device';
import { R0Renderer } from '../../engine/r0';
import type { RecordLayout } from '../../engine/record-layout';
import { packScene } from '../../engine/scene-pack';
import { WavefrontRenderer, type WavefrontVariant } from '../../engine/wavefront';
import { buildCornellBox } from '../../reference';
import { parseCieCsv } from '../../spectral';
import type { Reporter } from '../harness/report';

const SEED = 42;

function buildPacked() {
  const { scene, camera } = buildCornellBox({
    geometryJson,
    reflectanceCsv,
    lightEmissionCsv,
    cameraJson,
  });
  const observer = parseCieCsv(cieCsv);
  return { packed: packScene(scene, observer), camera };
}

/** Mean/max relative difference of two films' per-pixel mean luminance, plus
 * the flip census (pixels differing by more than half — threshold-diverged
 * paths, expected in ones and twos, design/06 part 2's territory) and the
 * worst pixel's identity for the eventual microscope. */
function filmAgreement(
  a: Float32Array,
  b: Float32Array,
  width: number,
): { meanRel: number; maxRel: number; flipped: number; worst: string } {
  const pixels = a.length / 4;
  let sumY = 0;
  for (let i = 0; i < pixels; i++) sumY += a[i * 4 + 1]! / Math.max(1, a[i * 4 + 3]!);
  const meanY = sumY / pixels;
  let sumRel = 0;
  let maxRel = 0;
  let flipped = 0;
  let worstIndex = 0;
  for (let i = 0; i < pixels; i++) {
    const ya = a[i * 4 + 1]! / Math.max(1, a[i * 4 + 3]!);
    const yb = b[i * 4 + 1]! / Math.max(1, b[i * 4 + 3]!);
    const rel = Math.abs(ya - yb) / Math.max(ya, 0.01 * meanY);
    sumRel += rel;
    if (rel > maxRel) {
      maxRel = rel;
      worstIndex = i;
    }
    if (rel > 0.5) flipped++;
  }
  const ya = a[worstIndex * 4 + 1]! / Math.max(1, a[worstIndex * 4 + 3]!);
  const yb = b[worstIndex * 4 + 1]! / Math.max(1, b[worstIndex * 4 + 3]!);
  const worst = `(${worstIndex % width},${Math.floor(worstIndex / width)}) Ya=${ya.toExponential(3)} Yb=${yb.toExponential(3)}`;
  return { meanRel: sumRel / pixels, maxRel, flipped, worst };
}

async function renderWaves(
  renderer: { renderWave?: (s: number) => void; renderBatch?: (s: number, n: number) => void },
  spp: number,
): Promise<void> {
  for (let s = 0; s < spp; s++) {
    if (renderer.renderWave) renderer.renderWave(s);
    else renderer.renderBatch!(s, 1);
  }
}

export async function runRLadder(ctx: DeviceContext, report: Reporter): Promise<boolean> {
  const { packed, camera } = buildPacked();
  let allPass = true;

  // --- Correctness: 96², 8 spp, depth 8, all variants vs the R0 anchor.
  const correctnessOptions = { width: 96, height: 96, seed: SEED, maxDepth: 8 };
  const r0 = R0Renderer.create(ctx, packed, camera, correctnessOptions);
  await renderWaves(r0, 8);
  const r0Film = await r0.readFilm();
  // Anchor sanity: R0 must be non-black (poison discipline — an all-zero
  // anchor would make broken variants "agree").
  let anchorY = 0;
  for (let i = 0; i < r0Film.length; i += 4) anchorY += r0Film[i + 1]!;
  if (!(anchorY > 0)) {
    report.log({
      probe: 'R-ladder',
      case: 'R0 anchor sanity',
      params: {},
      numbers: { result: 'FAIL: anchor film is black' },
    });
    return false;
  }

  const correctnessVariants: [string, WavefrontVariant, RecordLayout][] = [
    ['R1 aos', 'r1', 'aos'],
    ['R2 aos', 'r2', 'aos'],
    ['R1 hybrid', 'r1', 'hybrid'],
    ['R2 hybrid', 'r2', 'hybrid'],
  ];
  for (const [name, variant, layout] of correctnessVariants) {
    const renderer = WavefrontRenderer.create(
      ctx,
      packed,
      camera,
      correctnessOptions,
      variant,
      layout,
    );
    await renderWaves(renderer, 8);
    const film = await renderer.readFilm();
    const { meanRel, maxRel, flipped, worst } = filmAgreement(r0Film, film, 96);
    // Gate: arithmetic-scale mean agreement; a handful of threshold-diverged
    // pixels is expected (individual paths forking at f32 decision
    // boundaries), a crowd of them is a bug.
    const pass = meanRel < 1e-3 && flipped <= 5;
    allPass &&= pass;
    report.log({
      probe: 'R-ladder',
      case: `correctness ${name} vs R0`,
      params: { size: 96, spp: 8, depth: 8 },
      numbers: { result: pass ? 'PASS' : 'FAIL', meanRel, maxRel, flipped, worst },
    });
  }

  // --- Timing: ms per 1-spp wave at 256², depth sweep, median of 8 after
  // 2 warmup waves (aggregate-not-singleton is satisfied per wave: each wave
  // is ~65k paths).
  const timeVariant = async (
    make: (depth: number) => {
      renderWave?: (s: number) => void;
      renderBatch?: (s: number, n: number) => void;
    },
    depth: number,
  ): Promise<number> => {
    const renderer = make(depth);
    await renderWaves(renderer, 2); // warmup + pipeline compile settle
    await ctx.device.queue.onSubmittedWorkDone();
    const times: number[] = [];
    for (let s = 2; s < 10; s++) {
      const start = performance.now();
      if (renderer.renderWave) renderer.renderWave(s);
      else renderer.renderBatch!(s, 1);
      await ctx.device.queue.onSubmittedWorkDone();
      times.push(performance.now() - start);
    }
    times.sort((x, y) => x - y);
    return times[Math.floor(times.length / 2)]!;
  };

  const results: Record<string, Record<number, number>> = {};
  for (const depth of [4, 8, 16]) {
    const timingOptions = { width: 256, height: 256, seed: SEED, maxDepth: depth };
    results[`R0`] ??= {};
    results[`R1`] ??= {};
    results[`R2`] ??= {};
    results.R0![depth] = await timeVariant(
      (d) => R0Renderer.create(ctx, packed, camera, { ...timingOptions, maxDepth: d }),
      depth,
    );
    results.R1![depth] = await timeVariant(
      (d) =>
        WavefrontRenderer.create(
          ctx,
          packed,
          camera,
          { ...timingOptions, maxDepth: d },
          'r1',
          'aos',
        ),
      depth,
    );
    results.R2![depth] = await timeVariant(
      (d) =>
        WavefrontRenderer.create(
          ctx,
          packed,
          camera,
          { ...timingOptions, maxDepth: d },
          'r2',
          'aos',
        ),
      depth,
    );
    report.log({
      probe: 'R-ladder',
      case: `timing depth ${depth} (256², 1-spp wave)`,
      params: { depth },
      numbers: {
        r0Ms: results.R0![depth]!,
        r1Ms: results.R1![depth]!,
        r2Ms: results.R2![depth]!,
        r1OverR0: results.R1![depth]! / results.R0![depth]!,
        r2OverR0: results.R2![depth]! / results.R0![depth]!,
        r2OverR1: results.R2![depth]! / results.R1![depth]!,
      },
    });
  }

  // --- Layout sweep (experiment 002): both wavefront variants at depth 8.
  for (const [name, variant] of [
    ['R1', 'r1'],
    ['R2', 'r2'],
  ] as [string, WavefrontVariant][]) {
    const aosMs = await timeVariant(
      (d) =>
        WavefrontRenderer.create(
          ctx,
          packed,
          camera,
          { width: 256, height: 256, seed: SEED, maxDepth: d },
          variant,
          'aos',
        ),
      8,
    );
    const hybridMs = await timeVariant(
      (d) =>
        WavefrontRenderer.create(
          ctx,
          packed,
          camera,
          { width: 256, height: 256, seed: SEED, maxDepth: d },
          variant,
          'hybrid',
        ),
      8,
    );
    report.log({
      probe: 'R-ladder',
      case: `layout ${name} @ depth 8`,
      params: { depth: 8 },
      numbers: { aosMs, hybridMs, hybridOverAos: hybridMs / aosMs },
    });
  }

  return allPass;
}
