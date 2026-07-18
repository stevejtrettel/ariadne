// The fork protocol, tested entirely CPU-side: real transcripts from the
// glass Cornell scene, cloned and surgically perturbed to produce each fork
// kind. The protocol must find the right fork at the right bounce with the
// right comparands — and stay silent on identical or merely wobbling inputs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PinholeCamera } from '../../src/endpoints';
import { parseCieCsv } from '../../src/spectral';
import {
  buildCornellBox,
  compareTranscripts,
  transcribeSample,
  ulpDiff32,
} from '../../src/reference';
import type { PathTranscript } from '../../src/reference';

const data = {
  geometryJson: readFileSync('data/cornell-box/geometry.json', 'utf8'),
  reflectanceCsv: readFileSync('data/cornell-box/reflectance.csv', 'utf8'),
  lightEmissionCsv: readFileSync('data/cornell-box/light-emission.csv', 'utf8'),
  cameraJson: readFileSync('data/cornell-box/camera.json', 'utf8'),
};
const observer = parseCieCsv(readFileSync('data/cie/CIE_xyz_1931_2deg.csv', 'utf8'));
const options = { width: 32, height: 32, maxDepth: 8, seed: 42 };

const { scene, camera: spec } = buildCornellBox(data, { glass: true });
const camera = new PinholeCamera(spec);

function transcript(px: number, py: number, s: number): PathTranscript {
  return transcribeSample(scene, camera, observer, px, py, s, options);
}

/** Deep structural clone (transcripts are plain data). */
function clone(t: PathTranscript): PathTranscript {
  return JSON.parse(JSON.stringify(t)) as PathTranscript;
}

/** Shed readonly for surgical perturbation. */
function mutable(t: PathTranscript): {
  bounces: PathTranscript['bounces'][number][];
  terminal: string;
} {
  return t as unknown as { bounces: PathTranscript['bounces'][number][]; terminal: string };
}

/** A transcript with ≥ 2 bounces and a real hit chain, for perturbing. */
function longTranscript(): PathTranscript {
  for (let s = 0; s < 32; s++) {
    const t = transcript(16, 16, s);
    if (t.bounces.length >= 3 && t.bounces.every((b) => b.hit !== null)) return t;
  }
  throw new Error('no suitable transcript found');
}

describe('reference/ulpDiff32', () => {
  it('measures f32 ulp distance', () => {
    expect(ulpDiff32(1, 1)).toBe(0);
    expect(ulpDiff32(0, -0)).toBe(0);
    const one = 1;
    const next = 1 + 2 ** -23; // one f32 ulp above 1
    expect(ulpDiff32(one, next)).toBe(1);
    expect(ulpDiff32(-one, -next)).toBe(1);
    expect(ulpDiff32(1, 2)).toBe(2 ** 23);
    expect(ulpDiff32(-1e-30, 1e-30)).toBeGreaterThan(0);
    expect(ulpDiff32(1, Infinity)).toBe(Infinity);
    // f64 noise below f32 resolution rounds to the same f32: 0 ulps.
    expect(ulpDiff32(1, 1 + 1e-12)).toBe(0);
  });
});

describe('reference/compareTranscripts (the fork protocol)', () => {
  it('identical transcripts: no fork, nothing flagged', () => {
    const t = longTranscript();
    const report = compareTranscripts(t, clone(t), { maxDepth: options.maxDepth });
    expect(report.fork).toBeNull();
    expect(report.comparedBounces).toBe(t.bounces.length);
    expect(report.diffs.every((d) => !d.flagged)).toBe(true);
    expect(report.diffs.every((d) => d.relDiff === 0)).toBe(true);
  });

  it('sub-scale wobble: field diffs recorded, none flagged, no fork', () => {
    const t = longTranscript();
    const b = clone(t);
    const hit = b.bounces[1]!.hit!;
    (hit as { t: number }).t = hit.t * (1 + 1e-7); // below the 1e-5 scale
    const report = compareTranscripts(t, b, { maxDepth: options.maxDepth });
    expect(report.fork).toBeNull();
    const diff = report.diffs.find((d) => d.bounce === 1 && d.field === 'hit.t')!;
    expect(diff.relDiff).toBeGreaterThan(0);
    expect(diff.flagged).toBe(false);
  });

  it('super-scale drift: flagged, still no fork', () => {
    const t = longTranscript();
    const b = clone(t);
    const hit = b.bounces[1]!.hit!;
    (hit as { t: number }).t = hit.t * (1 + 1e-3);
    const report = compareTranscripts(t, b, { maxDepth: options.maxDepth });
    expect(report.fork).toBeNull();
    expect(report.diffs.find((d) => d.bounce === 1 && d.field === 'hit.t')!.flagged).toBe(true);
  });

  it('detects an intersection fork (different primitive) and stops there', () => {
    const t = longTranscript();
    const b = clone(t);
    const hit = b.bounces[1]!.hit!;
    (hit as { prim: number }).prim = (hit.prim + 1) % scene.primitives.length;
    const report = compareTranscripts(t, b, { maxDepth: options.maxDepth });
    expect(report.fork).not.toBeNull();
    expect(report.fork!.kind).toBe('intersection');
    expect(report.fork!.bounce).toBe(1);
    // Field-diffing stopped at the fork: nothing from later bounces.
    expect(report.diffs.every((d) => d.bounce <= 1)).toBe(true);
  });

  it('detects a hit/miss fork', () => {
    const t = longTranscript();
    const b = clone(t);
    const cut = b.bounces[1]!;
    cut.hit = null;
    cut.emissive = null;
    cut.nee = null;
    cut.event = null;
    cut.throughputAfter = null;
    cut.roulette = null;
    mutable(b).bounces = b.bounces.slice(0, 2);
    mutable(b).terminal = 'miss';
    const report = compareTranscripts(t, b, { maxDepth: options.maxDepth });
    expect(report.fork!.kind).toBe('intersection');
    expect(report.fork!.bounce).toBe(1);
    expect(report.fork!.description).toContain('miss');
  });

  it('detects a lobe fork with the straddled comparand', () => {
    // Find a glass transcript with a dielectric event.
    let t: PathTranscript | null = null;
    let bounceIndex = -1;
    outer: for (let s = 0; s < 64; s++) {
      for (const [px, py] of [
        [10, 22],
        [11, 21],
        [12, 20],
      ] as const) {
        const candidate = transcript(px, py, s);
        for (const bounce of candidate.bounces) {
          if (bounce.event?.kind === 'delta' && bounce.event.lobe !== 'mirror') {
            t = candidate;
            bounceIndex = bounce.bounce;
            break outer;
          }
        }
      }
    }
    expect(t).not.toBeNull();
    const b = clone(t!);
    const event = b.bounces[bounceIndex]!.event as {
      lobe: string;
      fresnelF: number;
      uLobe: number;
    };
    // Flip the lobe and nudge F to the other side of u — the textbook fork.
    event.lobe = event.lobe === 'reflect' ? 'transmit' : 'reflect';
    event.fresnelF =
      event.lobe === 'reflect' ? event.uLobe + 1e-7 : Math.max(0, event.uLobe - 1e-7);
    const report = compareTranscripts(t!, b, { maxDepth: options.maxDepth });
    expect(report.fork!.kind).toBe('lobe');
    expect(report.fork!.bounce).toBe(bounceIndex);
    expect(report.fork!.comparands.uLobe).toBe(event.uLobe);
    expect(report.fork!.ulpGap).toBeGreaterThan(0);
    expect(report.diffs.every((d) => d.bounce <= bounceIndex)).toBe(true);
  });

  it('detects a roulette fork with u against both q values', () => {
    // Roulette needs bounce ≥ 3: find a transcript whose roulette survived.
    let t: PathTranscript | null = null;
    let bounceIndex = -1;
    for (let s = 0; s < 64 && !t; s++) {
      const candidate = transcript(16, 16, s);
      for (const bounce of candidate.bounces) {
        if (bounce.roulette?.survived) {
          t = candidate;
          bounceIndex = bounce.bounce;
          break;
        }
      }
    }
    expect(t).not.toBeNull();
    const b = clone(t!);
    const roulette = b.bounces[bounceIndex]!.roulette as { q: number; survived: boolean };
    roulette.survived = false;
    roulette.q = b.bounces[bounceIndex]!.roulette!.u - 1e-7;
    mutable(b).bounces = b.bounces.slice(0, bounceIndex + 1);
    mutable(b).terminal = 'roulette';
    const report = compareTranscripts(t!, b, { maxDepth: options.maxDepth });
    expect(report.fork!.kind).toBe('roulette');
    expect(report.fork!.bounce).toBe(bounceIndex);
    expect(report.fork!.comparands.u).toBe(t!.bounces[bounceIndex]!.roulette!.u);
  });

  it('depth-limit semantics: a missing final extension is not a fork', () => {
    // Simulate the wavefront engines' final bounce: no event sampled.
    const shallow = { ...options, maxDepth: 2 };
    let t: PathTranscript | null = null;
    for (let s = 0; s < 16 && !t; s++) {
      const candidate = transcribeSample(scene, camera, observer, 16, 16, s, shallow);
      if (candidate.terminal === 'maxDepth' && candidate.bounces.length === 2) t = candidate;
    }
    expect(t).not.toBeNull();
    const b = clone(t!);
    const last = b.bounces[1]!;
    last.event = null;
    last.throughputAfter = null;
    last.roulette = null;
    const report = compareTranscripts(t!, b, { maxDepth: 2 });
    expect(report.fork).toBeNull();
    expect(report.notes.some((n) => n.includes('depth limit'))).toBe(true);
  });
});
