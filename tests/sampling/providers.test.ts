// Behavioral tests for the provider seams (design/01): the overlay seam
// PSSMLT and scripted debugging stand on, the recording seam the microscope
// stands on, and the stream's name→axis contract. The first attempt gate pins the
// generator's values; these pin the semantics around it.

import { describe, expect, it } from 'vitest';

import {
  BASE_SIZE,
  BaseSlot,
  BounceSlot,
  HashProvider,
  OverlayProvider,
  RecordingProvider,
  SampleStream,
  baseAxis,
  bounceAxis,
} from '../../src/sampling';

const KEY = { pixelX: 3, pixelY: 5, sampleIndex: 11, seed: 42 };

describe('HashProvider', () => {
  it('is a pure function of its key: two instances agree', () => {
    const a = new HashProvider(KEY);
    const b = new HashProvider({ ...KEY });
    for (let axis = 0; axis < 200; axis++) {
      expect(Object.is(a.value(axis), b.value(axis))).toBe(true);
    }
  });

  it('any axis is computable in isolation, in any order', () => {
    const forward = new HashProvider(KEY);
    const backward = new HashProvider(KEY);
    const axes = [0, 17, 99, 5, 1_000_000];
    const values = axes.map((a) => forward.value(a));
    const reversed = [...axes].reverse().map((a) => backward.value(a));
    expect(reversed.reverse()).toStrictEqual(values);
  });

  it('distinct seeds give different realizations', () => {
    const a = new HashProvider(KEY);
    const b = new HashProvider({ ...KEY, seed: KEY.seed + 1 });
    let differing = 0;
    for (let axis = 0; axis < 64; axis++) {
      if (a.value(axis) !== b.value(axis)) differing++;
    }
    expect(differing).toBeGreaterThan(60);
  });
});

describe('OverlayProvider (the PSSMLT / scripting seam)', () => {
  it('serves overrides at chosen axes and falls back elsewhere', () => {
    const fallback = new HashProvider(KEY);
    const axis = bounceAxis(2, BounceSlot.BsdfU);
    const overlay = new OverlayProvider(new Map([[axis, 0.125]]), fallback);
    expect(overlay.value(axis)).toBe(0.125);
    const other = bounceAxis(2, BounceSlot.BsdfV);
    expect(Object.is(overlay.value(other), fallback.value(other))).toBe(true);
  });

  it('an override of 0 is served, not skipped', () => {
    const overlay = new OverlayProvider(new Map([[7, 0]]), new HashProvider(KEY));
    expect(overlay.value(7)).toBe(0);
  });
});

describe('RecordingProvider (the microscope seam)', () => {
  it('records every consumed (axis, value) in consumption order', () => {
    const inner = new HashProvider(KEY);
    const recording = new RecordingProvider(inner);
    const stream = new SampleStream(recording);
    stream.wavelength();
    stream.bsdfDirection(0);
    stream.roulette(3);
    expect(recording.transcript.map((e) => e.axis)).toStrictEqual([
      baseAxis(BaseSlot.Wavelength),
      bounceAxis(0, BounceSlot.BsdfU),
      bounceAxis(0, BounceSlot.BsdfV),
      bounceAxis(3, BounceSlot.Roulette),
    ]);
    for (const entry of recording.transcript) {
      expect(Object.is(entry.value, inner.value(entry.axis))).toBe(true);
    }
  });
});

describe('addressing', () => {
  it('no axis collides across blocks and bounces (injectivity)', () => {
    const seen = new Set<number>();
    for (let a = 0; a < BASE_SIZE; a++) {
      expect(seen.has(a)).toBe(false);
      seen.add(a);
    }
    const slots = Object.values(BounceSlot).filter((v): v is number => typeof v === 'number');
    for (let bounce = 0; bounce < 32; bounce++) {
      for (const slot of slots) {
        const axis = bounceAxis(bounce, slot);
        expect(seen.has(axis)).toBe(false);
        seen.add(axis);
      }
    }
  });

  it('rejects negative and fractional bounce indices', () => {
    expect(() => bounceAxis(-1, BounceSlot.BsdfU)).toThrow(RangeError);
    expect(() => bounceAxis(1.5, BounceSlot.BsdfU)).toThrow(RangeError);
  });
});
