// The addressing scheme's load-bearing property: axis indices are injective —
// no two distinct decisions can ever read the same axis.
import { describe, expect, it } from 'vitest';
import {
  BASE_SIZE,
  BOUNCE_STRIDE,
  BaseSlot,
  BounceSlot,
  baseAxis,
  bounceAxis,
} from '../../src/sampling';

const baseSlots = Object.values(BaseSlot).filter((v): v is BaseSlot => typeof v === 'number');
const bounceSlots = Object.values(BounceSlot).filter((v): v is BounceSlot => typeof v === 'number');

describe('sampling/addressing', () => {
  it('keeps every slot inside its block', () => {
    for (const slot of baseSlots) expect(baseAxis(slot)).toBeLessThan(BASE_SIZE);
    for (const slot of bounceSlots) expect(slot).toBeLessThan(BOUNCE_STRIDE);
  });

  it('assigns distinct axes to all decisions across many bounces', () => {
    const seen = new Set<number>();
    for (const slot of baseSlots) seen.add(baseAxis(slot));
    for (let bounce = 0; bounce < 64; bounce++) {
      for (const slot of bounceSlots) seen.add(bounceAxis(bounce, slot));
    }
    expect(seen.size).toBe(baseSlots.length + 64 * bounceSlots.length);
  });

  it('never lets bounce blocks reach into the base block', () => {
    for (const slot of bounceSlots) {
      expect(bounceAxis(0, slot)).toBeGreaterThanOrEqual(BASE_SIZE);
    }
  });

  it('is independent of path history by construction (pure arithmetic)', () => {
    // The same (bounce, slot) always maps to the same axis — there is no other
    // input for it to depend on. This test documents the property; the type
    // signature enforces it.
    expect(bounceAxis(3, BounceSlot.Roulette)).toBe(
      BASE_SIZE + 3 * BOUNCE_STRIDE + BounceSlot.Roulette,
    );
  });

  it('rejects invalid bounce indices', () => {
    expect(() => bounceAxis(-1, BounceSlot.BsdfU)).toThrow(RangeError);
    expect(() => bounceAxis(1.5, BounceSlot.BsdfU)).toThrow(RangeError);
  });
});
