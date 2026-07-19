// The CPU path transcript (design/07): the observer must be invisible to the
// render (bit-identity), the transcript deterministic (the replay invariant),
// faithful (its recorded contributions re-sum to the exact radiance), and
// complete (every decision present with its comparands).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PinholeCamera } from '../../src/endpoints';
import { parseCieCsv } from '../../src/spectral';
import type { Spectral4 } from '../../src/spectral';
import {
  Film,
  TranscriptBuilder,
  buildCornellBox,
  renderSample,
  transcribeSample,
} from '../../src/reference';

const data = {
  geometryJson: readFileSync('data/cornell-box/geometry.json', 'utf8'),
  reflectanceCsv: readFileSync('data/cornell-box/reflectance.csv', 'utf8'),
  lightEmissionCsv: readFileSync('data/cornell-box/light-emission.csv', 'utf8'),
  cameraJson: readFileSync('data/cornell-box/camera.json', 'utf8'),
};
const observer = parseCieCsv(readFileSync('data/cie/CIE_xyz_1931_2deg.csv', 'utf8'));

const options = { width: 32, height: 32, maxDepth: 8, seed: 42 };

function build(glass: boolean) {
  const { scene, camera } = buildCornellBox(data, glass ? { glass: true } : {});
  return { scene, camera: new PinholeCamera(camera) };
}

describe('reference/transcript', () => {
  it('an attached observer does not perturb the render (bit-identity)', () => {
    for (const glass of [false, true]) {
      const { scene, camera } = build(glass);
      const plain = new Film(options.width, options.height);
      const observed = new Film(options.width, options.height);
      for (let s = 0; s < 4; s++) {
        for (const [px, py] of [
          [16, 16],
          [8, 24],
          [24, 8],
          [3, 3],
        ] as const) {
          renderSample(scene, camera, observer, plain, px, py, s, options);
          renderSample(
            scene,
            camera,
            observer,
            observed,
            px,
            py,
            s,
            options,
            new TranscriptBuilder(),
          );
          expect(observed.pixelXyz(px, py)).toEqual(plain.pixelXyz(px, py));
        }
      }
    }
  });

  it('transcribes deterministically (per-path replay)', () => {
    const { scene, camera } = build(true);
    const a = transcribeSample(scene, camera, observer, 16, 16, 3, options);
    const b = transcribeSample(scene, camera, observer, 16, 16, 3, options);
    expect(b).toEqual(a);
  });

  it('recorded contributions re-sum to the exact radiance', () => {
    const { scene, camera } = build(true);
    for (let s = 0; s < 8; s++) {
      const t = transcribeSample(scene, camera, observer, 16, 16, s, options);
      let acc: Spectral4 = [0, 0, 0, 0];
      for (const bounce of t.bounces) {
        if (bounce.emissive) {
          const c = bounce.emissive.contribution;
          acc = [acc[0] + c[0], acc[1] + c[1], acc[2] + c[2], acc[3] + c[3]];
        }
        if (bounce.nee?.contribution) {
          const c = bounce.nee.contribution;
          acc = [acc[0] + c[0], acc[1] + c[1], acc[2] + c[2], acc[3] + c[3]];
        }
      }
      expect(acc).toEqual(t.radiance);
    }
  });

  it('records a complete biography: hits, events, terminal, sample axes', () => {
    const { scene, camera } = build(false);
    const t = transcribeSample(scene, camera, observer, 16, 16, 0, options);
    expect(t.key).toEqual({ pixelX: 16, pixelY: 16, sampleIndex: 0, seed: 42 });
    expect(t.pdfSum).toBeGreaterThan(0);
    expect(t.bounces.length).toBeGreaterThan(0);
    expect(t.terminal).not.toBe('none');
    // A center ray in the closed box always hits something first.
    const first = t.bounces[0]!;
    expect(first.hit).not.toBeNull();
    expect(first.hit!.prim).toBeGreaterThanOrEqual(0);
    expect(first.hit!.prim).toBeLessThan(scene.primitives.length);
    expect(first.hit!.t).toBeGreaterThan(0);
    // Every non-final bounce that continued has an event and a throughput.
    for (const b of t.bounces.slice(0, -1)) {
      expect(b.hit).not.toBeNull();
      expect(b.event).not.toBeNull();
      expect(b.event!.kind).not.toBe('absorbed');
      expect(b.throughputAfter).not.toBeNull();
    }
    // Roulette fires only from its start bounce.
    for (const b of t.bounces) {
      if (b.bounce < 3) expect(b.roulette).toBeNull();
    }
    // The raw sample transcript rode along, in consumption order.
    expect(t.samples!.length).toBeGreaterThan(0);
    expect(t.samples![0]!.axis).toBe(0); // FilmX is consumed first
  });

  it('delta events carry their lobe identity and comparands', () => {
    const { scene, camera } = build(true);
    let sawDielectric = false;
    let sawMirror = false;
    // Scan pixels on the glass sphere and mirror sphere until both delta
    // shapes have appeared (32×32 framing: glass lower-left, mirror right).
    outer: for (let s = 0; s < 16; s++) {
      for (const [px, py] of [
        [10, 22],
        [11, 21],
        [23, 14],
        [22, 15],
        [24, 13],
      ] as const) {
        const t = transcribeSample(scene, camera, observer, px, py, s, options);
        for (const b of t.bounces) {
          if (b.event?.kind !== 'delta') continue;
          if (b.event.lobe === 'mirror') {
            sawMirror = true;
            expect(b.event.uLobe).toBeNull();
            expect(b.event.fresnelF).toBeNull();
          } else {
            sawDielectric = true;
            // The comparands: u strictly below F on the reflect branch,
            // at or above it on the transmit branch.
            expect(b.event.uLobe).not.toBeNull();
            expect(b.event.fresnelF).not.toBeNull();
            if (b.event.lobe === 'reflect') {
              expect(b.event.uLobe!).toBeLessThan(b.event.fresnelF!);
            } else {
              expect(b.event.uLobe!).toBeGreaterThanOrEqual(b.event.fresnelF!);
            }
          }
        }
        if (sawDielectric && sawMirror) break outer;
      }
    }
    expect(sawDielectric).toBe(true);
    expect(sawMirror).toBe(true);
  });
});
