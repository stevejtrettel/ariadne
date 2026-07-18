// The trace decoder against a hand-encoded buffer following trace-layout's
// lane table — the TS half of the writer/decoder pair (trace.wgsl is the
// other half; the phase-C gate exercises the pair end to end on device).
import { describe, expect, it } from 'vitest';
import {
  TRACE_BOUNCE_VEC4S,
  TRACE_HEADER_VEC4S,
  decodeTrace,
  poisonTraceData,
  traceBufferBytes,
} from '../../src/engine/trace-layout';

const MAX_DEPTH = 4;
const KEY = { pixelX: 5, pixelY: 7, sampleIndex: 2, seed: 42 };
const ORIGIN = { x: 1, y: 2, z: 3 };

function freshBuffer(): { f32: Float32Array; u32: Uint32Array } {
  const poison = poisonTraceData(MAX_DEPTH);
  const f32 = new Float32Array(poison.buffer);
  return { f32, u32: poison };
}

function writeHeader(b: { f32: Float32Array; u32: Uint32Array }): void {
  b.f32.set([400, 500, 600, 700], 0); // lambdas
  b.f32[4] = 0.25; // pdfSum
  b.f32[5] = 0.5; // jx
  b.f32[6] = 0.5; // jy
  b.u32[7] = 1; // header status
  b.f32.set([0, 0, 1], 8); // camera direction
}

function bounceBase(bounce: number): number {
  return (TRACE_HEADER_VEC4S + bounce * TRACE_BOUNCE_VEC4S) * 4;
}

describe('engine/trace-layout', () => {
  it('sizes the buffer from the lane table', () => {
    expect(traceBufferBytes(8)).toBe((3 + 8 * 13) * 16);
  });

  it('refuses a poison-intact header (debug plumbing never fired)', () => {
    const { f32 } = freshBuffer();
    expect(() => decodeTrace(f32, { key: KEY, cameraOrigin: ORIGIN, maxDepth: MAX_DEPTH })).toThrow(
      /header unwritten/,
    );
  });

  it('decodes a full bounce: hit, emissive, NEE, delta event, roulette death', () => {
    const b = freshBuffer();
    writeHeader(b);
    const base = bounceBase(0);
    // B0-B2: hit on prim 6, second triangle.
    b.f32[base] = 1.5;
    b.u32[base + 1] = 6;
    b.u32[base + 2] = 1;
    b.u32[base + 3] = 1; // TRACE_HIT
    b.f32.set([10, 20, 30], base + 4);
    b.f32.set([0, 1, 0], base + 8);
    // B3-B4: emissive with a valid pdf.
    b.u32[base + 12] = 1;
    b.f32[base + 13] = 0.75; // misWeight
    b.f32[base + 14] = 0.002; // pdfLightSolidAngle
    b.f32[base + 15] = 1; // pdf valid
    b.f32.set([1, 2, 3, 4], base + 16);
    // B5-B8: NEE, visible.
    b.u32[base + 20] = 1;
    b.f32[base + 21] = 0.9; // cosLight
    b.f32[base + 22] = 1e-5; // pdfArea
    b.u32[base + 23] = 1; // visible
    b.f32.set([100, 548, 200], base + 24);
    b.f32[base + 27] = 0.004; // pdfSolidAngle
    b.f32[base + 28] = 0.6; // misWeight
    b.f32[base + 29] = 0.8; // cosSurface
    b.f32.set([0.1, 0.2, 0.3, 0.4], base + 32);
    // B9-B11: delta transmit with comparands.
    b.u32[base + 36] = 2; // delta
    b.u32[base + 37] = 3; // transmit
    b.f32[base + 38] = 0.041; // uLobe
    b.f32[base + 39] = 0.04; // fresnelF
    b.f32.set([0.1, -0.2, 0.97], base + 40);
    b.f32.set([0.9, 0.9, 0.9, 0.9], base + 44); // throughputAfter
    // B12: roulette died.
    b.u32[base + 48] = 2;
    b.f32[base + 49] = 0.3; // q
    b.f32[base + 50] = 0.7; // u

    const t = decodeTrace(b.f32, { key: KEY, cameraOrigin: ORIGIN, maxDepth: MAX_DEPTH });
    expect(t.key).toEqual(KEY);
    expect(t.lambdas).toEqual([400, 500, 600, 700]);
    expect(t.pdfSum).toBeCloseTo(0.25, 12);
    expect(t.cameraRay.origin).toEqual(ORIGIN);
    expect(t.bounces).toHaveLength(1);
    const bounce = t.bounces[0]!;
    expect(bounce.hit).toEqual({
      prim: 6,
      t: 1.5,
      position: { x: 10, y: 20, z: 30 },
      normal: { x: 0, y: 1, z: 0 },
      secondTriangle: true,
    });
    expect(bounce.emissive!.misWeight).toBeCloseTo(0.75, 12);
    expect(bounce.emissive!.pdfLightSolidAngle).toBeCloseTo(0.002, 8);
    expect(bounce.nee!.occluded).toBe(false);
    expect(bounce.nee!.pdfSolidAngle).toBeCloseTo(0.004, 8);
    expect(bounce.nee!.contribution).not.toBeNull();
    expect(bounce.event).toMatchObject({ kind: 'delta', lobe: 'transmit' });
    if (bounce.event?.kind === 'delta') {
      expect(bounce.event.uLobe).toBeCloseTo(0.041, 6);
      expect(bounce.event.fresnelF).toBeCloseTo(0.04, 6);
    }
    expect(bounce.throughputAfter).not.toBeNull();
    expect(bounce.roulette).toMatchObject({ survived: false });
    expect(t.terminal).toBe('roulette');
    // Radiance = emissive + NEE contributions.
    expect(t.radiance[0]).toBeCloseTo(1.1, 5);
    expect(t.radiance[3]).toBeCloseTo(4.4, 5);
  });

  it('decodes a miss, an untested NEE, and depth exhaustion', () => {
    const b = freshBuffer();
    writeHeader(b);
    // Bounce 0: hit prim 2, lambertian continuous, NEE untested (cosLight<0).
    let base = bounceBase(0);
    b.f32[base] = 2.0;
    b.u32[base + 1] = 2;
    b.u32[base + 2] = 0;
    b.u32[base + 3] = 1;
    b.f32.set([1, 1, 1], base + 4);
    b.f32.set([0, 0, -1], base + 8);
    b.u32[base + 20] = 1; // nee attempted
    b.f32[base + 21] = -0.2; // cosLight < 0
    b.f32[base + 22] = 1e-5;
    b.u32[base + 23] = 0; // untested
    b.u32[base + 36] = 1; // continuous
    b.f32.set([0.5, 0.5, 0.7], base + 40);
    b.f32[base + 43] = 0.3; // pdf
    b.f32.set([0.8, 0.8, 0.8, 0.8], base + 44);
    // Bounce 1: miss.
    base = bounceBase(1);
    b.u32[base + 3] = 2; // TRACE_MISS

    const t = decodeTrace(b.f32, { key: KEY, cameraOrigin: ORIGIN, maxDepth: MAX_DEPTH });
    expect(t.bounces).toHaveLength(2);
    expect(t.bounces[0]!.nee!.occluded).toBeNull();
    expect(t.bounces[0]!.nee!.pdfSolidAngle).toBeNull();
    expect(t.bounces[0]!.event).toMatchObject({
      kind: 'continuous',
      pdfSolidAngle: expect.any(Number),
    });
    expect(t.bounces[1]!.hit).toBeNull();
    expect(t.terminal).toBe('miss');
    expect(t.radiance).toEqual([0, 0, 0, 0]);
  });
});
