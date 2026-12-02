// Sample providers: the seam between "where random values come from" and "who
// consumes them". Rendering uses HashProvider; PSSMLT will substitute an
// OverlayProvider (stored, mutated coordinates with generator fallback); the
// path microscope wraps any provider in a RecordingProvider. Consumers never
// know which one they hold. See docs/design/01-sample-coordinates.md.
//
// Quarried from first-attempt/src/sampling/provider.ts under the binding
// seed-compatibility constraint (docs/architecture/04-rewrite-plan.md §6):
// the HashProvider keying, seed decorrelation, and value construction are
// part of the first-attempt-parity contract and must not change.

import { pcg4d, u32ToUnitF32 } from './pcg4d';

/**
 * The identity of one sample: everything the generator is allowed to depend
 * on. Nothing run-varying (time, frame count) may ever enter here — that is
 * what makes renders replayable and comparisons correlatable.
 *
 * `slotX`/`slotY` address a W×H grid of independent random streams — SLOT
 * identity, not a film pixel (design/09 decision 2 made the reading exact: a
 * light path owns a slot; its contribution lands wherever it lands; "pixel"
 * means only the film cell, and only measurement/ says it — design/13 §3).
 * For camera paths the slot coincides with the pixel by construction. The
 * rename is name-only: the hash consumes values, so seed parity (doc 04 §6)
 * is untouched.
 */
export interface SampleKey {
  readonly slotX: number;
  readonly slotY: number;
  readonly sampleIndex: number;
  /** Render-wide seed; distinct seeds give independent realizations. */
  readonly seed: number;
}

/** A source of primary-sample-space values for one sample key. */
export interface SampleProvider {
  /** The value at one axis of [0,1)^∞. Pure; any axis, any order. */
  value(axis: number): number;
}

/** The baseline generator: value = pcg4d(slotX, slotY, sampleIndex, axis ⊕ seedMix). */
export class HashProvider implements SampleProvider {
  private readonly key: SampleKey;
  private readonly seedMix: number;

  constructor(key: SampleKey) {
    this.key = key;
    // One extra hash decorrelates seeds that differ in few bits; cached so the
    // per-value cost stays a single pcg4d.
    this.seedMix = pcg4d(key.seed, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35)[0];
  }

  value(axis: number): number {
    const [x] = pcg4d(
      this.key.slotX,
      this.key.slotY,
      this.key.sampleIndex,
      (axis ^ this.seedMix) >>> 0,
    );
    return u32ToUnitF32(x);
  }
}

/**
 * Stored values at chosen axes, falling back to another provider elsewhere.
 * This is the PSSMLT seam (a mutated coordinate vector over a generator) and
 * the debugging seam (force a path down a chosen branch).
 */
export class OverlayProvider implements SampleProvider {
  constructor(
    private readonly overrides: ReadonlyMap<number, number>,
    private readonly fallback: SampleProvider,
  ) {}

  value(axis: number): number {
    return this.overrides.get(axis) ?? this.fallback.value(axis);
  }
}

/**
 * Passes values through while recording every (axis, value) consumed, in
 * order. The transcript is what the path microscope shows: exactly which
 * decisions a path made and with what randomness.
 */
export class RecordingProvider implements SampleProvider {
  readonly transcript: { axis: number; value: number }[] = [];

  constructor(private readonly inner: SampleProvider) {}

  value(axis: number): number {
    const value = this.inner.value(axis);
    this.transcript.push({ axis, value });
    return value;
  }
}
