// The provider seams: overlay (PSSMLT / scripted debugging) and recording
// (the path microscope).
import { describe, expect, it } from 'vitest';
import {
  HashProvider,
  OverlayProvider,
  RecordingProvider,
  SampleStream,
  type SampleKey,
} from '../../src/sampling';

const key: SampleKey = { pixelX: 7, pixelY: 11, sampleIndex: 0, seed: 1 };

describe('sampling/providers', () => {
  it('overlay returns overrides and falls back elsewhere', () => {
    const generator = new HashProvider(key);
    const overlay = new OverlayProvider(new Map([[5, 0.25]]), generator);
    expect(overlay.value(5)).toBe(0.25);
    expect(overlay.value(6)).toBe(generator.value(6));
  });

  it('overlay composes with streams: a scripted decision steers the path', () => {
    // Force the bounce-0 roulette axis; everything else comes from the
    // generator. This is the debugging seam working end to end.
    const generator = new HashProvider(key);
    const stream = new SampleStream(
      new OverlayProvider(new Map([[8 + 6, 0.999]]), generator), // bounceAxis(0, Roulette)
    );
    expect(stream.roulette(0)).toBe(0.999);
    expect(stream.bsdfDirection(0)).toEqual([generator.value(8 + 1), generator.value(8 + 2)]);
  });

  it('recording captures a full transcript in consumption order', () => {
    const recorder = new RecordingProvider(new HashProvider(key));
    const stream = new SampleStream(recorder);
    const [fx, fy] = stream.film();
    const w = stream.wavelength();
    const r = stream.roulette(2);
    expect(recorder.transcript).toEqual([
      { axis: 0, value: fx },
      { axis: 1, value: fy },
      { axis: 2, value: w },
      { axis: 8 + 2 * 16 + 6, value: r },
    ]);
  });

  it('recorded transcripts replay exactly through an overlay', () => {
    // Record a run, then replay it through an overlay with no generator noise:
    // the round trip PSSMLT and the microscope both depend on.
    const recorder = new RecordingProvider(new HashProvider(key));
    const first = new SampleStream(recorder);
    const before = [first.film(), first.bsdfDirection(0), first.roulette(0)] as const;

    const replayed = new OverlayProvider(
      new Map(recorder.transcript.map(({ axis, value }) => [axis, value])),
      { value: () => Number.NaN }, // fallback must never be consulted
    );
    const second = new SampleStream(replayed);
    const after = [second.film(), second.bsdfDirection(0), second.roulette(0)] as const;
    expect(after).toEqual(before);
  });
});
