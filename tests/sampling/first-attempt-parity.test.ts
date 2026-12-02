// THE STAGE-1 ORACLE GATE (docs/architecture/04-rewrite-plan.md §6, §7):
// seed compatibility is a binding constraint of the rewrite. The new
// sampling module must be bit-identical to the frozen first attempt — same hash,
// same value construction, same axis numbering — so that same-seed runs
// trace the same paths and every later gate is a per-path comparison.
// First attempt imports are sanctioned in tests only (doc 04 §5).

import { describe, expect, it } from 'vitest';

import {
  BASE_SIZE,
  BOUNCE_STRIDE,
  BaseSlot,
  BounceSlot,
  HashProvider,
  baseAxis,
  bounceAxis,
  pcg4d,
  u32ToUnitF32,
} from '../../src/sampling';
import {
  BASE_SIZE as ORACLE_BASE_SIZE,
  BOUNCE_STRIDE as ORACLE_BOUNCE_STRIDE,
  BaseSlot as FirstAttemptBaseSlot,
  BounceSlot as FirstAttemptBounceSlot,
  HashProvider as FirstAttemptHashProvider,
  baseAxis as firstAttemptBaseAxis,
  bounceAxis as firstAttemptBounceAxis,
  pcg4d as firstAttemptPcg4d,
  u32ToUnitF32 as firstAttemptU32ToUnitF32,
} from '../../first-attempt/src/sampling';

// A deterministic u32 sweep generator for test inputs (not part of the
// system under test — just varied, reproducible coverage).
function* u32Sweep(count: number, salt: number): Generator<number> {
  let state = salt >>> 0;
  for (let i = 0; i < count; i++) {
    state = (Math.imul(state, 747796405) + 2891336453) >>> 0;
    yield state;
  }
}

const EDGE_U32 = [0, 1, 2, 255, 256, 0x7fffffff, 0x80000000, 0xfffffffe, 0xffffffff];

describe('first attempt gate: generator bit-identity', () => {
  it('pcg4d matches the first attempt on edge and swept inputs', () => {
    const inputs: number[][] = [];
    for (const a of EDGE_U32) inputs.push([a, a ^ 0xffffffff, a >>> 1, (a + 1) >>> 0]);
    const sweep = [...u32Sweep(400, 0xa11ce)];
    for (let i = 0; i + 3 < sweep.length; i += 4) {
      inputs.push([sweep[i]!, sweep[i + 1]!, sweep[i + 2]!, sweep[i + 3]!]);
    }
    for (const [a, b, c, d] of inputs) {
      expect(pcg4d(a!, b!, c!, d!)).toStrictEqual(firstAttemptPcg4d(a!, b!, c!, d!));
    }
  });

  it('u32ToUnitF32 matches the first attempt and stays f32-exact', () => {
    for (const u of [...EDGE_U32, ...u32Sweep(200, 0xbeef)]) {
      const v = u32ToUnitF32(u);
      expect(Object.is(v, firstAttemptU32ToUnitF32(u))).toBe(true);
      expect(Math.fround(v)).toBe(v);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('HashProvider values are bit-identical to the first attempt across keys and axes', () => {
    const pixels = [0, 1, 7, 63, 255, 4095];
    const samples = [0, 1, 127, 65535];
    const seeds = [0, 1, 0xdeadbeef];
    const axes: number[] = [];
    for (let a = 0; a < BASE_SIZE; a++) axes.push(a);
    for (let bounce = 0; bounce < 6; bounce++) {
      for (let slot = 0; slot < BOUNCE_STRIDE; slot++) {
        axes.push(BASE_SIZE + bounce * BOUNCE_STRIDE + slot);
      }
    }
    axes.push(10_000, 1_000_003); // far outside any built consumer
    for (const pixelX of pixels) {
      for (const pixelY of pixels) {
        for (const sampleIndex of samples) {
          for (const seed of seeds) {
            // Same four values, both vocabularies: our key says slot (the
            // accurate reading, design/13 §3), the first attempt's says pixel.
            const ours = new HashProvider({ slotX: pixelX, slotY: pixelY, sampleIndex, seed });
            const firstAttempt = new FirstAttemptHashProvider({
              pixelX,
              pixelY,
              sampleIndex,
              seed,
            });
            for (const axis of axes) {
              expect(Object.is(ours.value(axis), firstAttempt.value(axis))).toBe(true);
            }
          }
        }
      }
    }
  });
});

describe('first attempt gate: addressing identity', () => {
  it('constants match', () => {
    expect(BASE_SIZE).toBe(ORACLE_BASE_SIZE);
    expect(BOUNCE_STRIDE).toBe(ORACLE_BOUNCE_STRIDE);
  });

  it('slot enums are numerically identical', () => {
    expect({ ...BaseSlot }).toStrictEqual({ ...FirstAttemptBaseSlot });
    expect({ ...BounceSlot }).toStrictEqual({ ...FirstAttemptBounceSlot });
  });

  it('axis arithmetic agrees over a deep sweep', () => {
    for (const slot of [BaseSlot.FilmX, BaseSlot.Wavelength, BaseSlot.Time]) {
      expect(baseAxis(slot)).toBe(firstAttemptBaseAxis(slot as number));
    }
    const slots = Object.values(BounceSlot).filter((v): v is number => typeof v === 'number');
    for (let bounce = 0; bounce < 64; bounce++) {
      for (const slot of slots) {
        expect(bounceAxis(bounce, slot)).toBe(firstAttemptBounceAxis(bounce, slot as number));
      }
    }
  });
});
