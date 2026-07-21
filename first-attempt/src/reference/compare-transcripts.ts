// The fork protocol (design/07, design/06 part 2): compare two path
// transcripts bounce by bounce until the first *structural* divergence —
// different hit, different lobe, different survival — then stop field-diffing
// and name the exact comparand that forked, with both sides' values and
// their f32 ulp gap. Two structurally different paths are different
// mathematical objects; diffing their coordinates past the fork is noise.
//
// Machine-blind on purpose: sides are "a" and "b", not "cpu" and "gpu". By
// convention the caller passes the higher-precision oracle as side a, but
// nothing here depends on it.
//
// Pre-fork field diffs are reported against the measured parity scales of
// experiments 004/005 (positions ~1e-5, pdfs ~1e-6). One documented
// exception: the wavefront engines' record position is the *offset* spawn
// origin, so their emissive-MIS solid-angle pdf carries a ~1e-5-scale
// deviation by design (wavefront-shade.wgsl's header note) — that field gets
// an annotated looser scale so a known approximation never reads as a
// finding.

import type { Vec3 } from '../geometry/vec';
import type { BounceTranscript, PathTranscript } from './transcript';

/** f32 ulp distance: both values are rounded to f32, reinterpreted as
 * lexicographically ordered integers, and differenced. 0 means bit-equal
 * (±0 counted equal); non-finite values give Infinity unless equal. */
export function ulpDiff32(a: number, b: number): number {
  const view = new DataView(new ArrayBuffer(4));
  view.setFloat32(0, a);
  const ua = view.getUint32(0);
  view.setFloat32(0, b);
  const ub = view.getUint32(0);
  if (ua === ub) return 0;
  const fa = Math.fround(a);
  const fb = Math.fround(b);
  if (fa === fb) return 0; // ±0
  if (!Number.isFinite(fa) || !Number.isFinite(fb)) return Infinity;
  // Monotone map from IEEE bits to the integer line.
  const key = (u: number): number => (u < 0x80000000 ? 0x80000000 + u : 0xffffffff - u);
  return Math.abs(key(ua) - key(ub));
}

export type ForkKind = 'intersection' | 'lobe' | 'survival' | 'roulette';

export interface Fork {
  readonly kind: ForkKind;
  readonly bounce: number;
  /** The forking comparand, both sides, plus the shared decision input where
   * one exists (uLobe, rouletteU — bit-exact across the bridge). */
  readonly comparands: Readonly<Record<string, number | string | null>>;
  /** f32 ulp gap between the two sides' threshold values, when meaningful. */
  readonly ulpGap: number | null;
  readonly description: string;
}

export interface FieldDiff {
  readonly bounce: number;
  readonly field: string;
  readonly a: number;
  readonly b: number;
  readonly relDiff: number;
  readonly ulpGap: number;
  /** True when the diff exceeds the field's measured parity scale. */
  readonly flagged: boolean;
  readonly note?: string;
}

export interface ForkReport {
  /** null = structurally identical over every compared bounce. */
  readonly fork: Fork | null;
  /** Field diffs up to (and at) the fork bounce, in path order. */
  readonly diffs: readonly FieldDiff[];
  /** Worst relative diff seen per field name (pre-fork). */
  readonly maxRelByField: Readonly<Record<string, number>>;
  readonly comparedBounces: number;
  readonly notes: readonly string[];
}

export interface CompareOptions {
  /** The render's max depth. On the final bounce the wavefront engines stop
   * before sampling an extension the wave could never trace, while the CPU
   * and R0 sample one anyway (it cannot contribute) — extension comparison
   * is skipped there when set. */
  readonly maxDepth?: number;
  /** Side b used a wavefront engine (offset-origin position in the record):
   * loosens the emissive pdf flag scale, annotated. */
  readonly wavefrontB?: boolean;
}

/** Measured parity scales (experiments 004/005): flag thresholds for
 * relative diffs, by field class. Exported for the light fork protocol
 * (compare-light-records.ts), which shares these comparands. */
export const SCALE_POSITION = 1e-5;
export const SCALE_PDF = 1e-6;
export const SCALE_VALUE = 1e-5; // throughput, weights, contributions (accumulated)
// Wavefront emissive-MIS pdf: the record position is the W-B-offset spawn
// origin (~4e-3 at Cornell scale, design/08), so the distance is long by
// ~2·offset/distance relative — up to ~2e-4 on short segments. See header.
const SCALE_PDF_OFFSET_ORIGIN = 3e-4;

function relDiff(a: number, b: number, denomOverride?: number): number {
  const denom = denomOverride ?? Math.max(Math.abs(a), Math.abs(b));
  if (denom === 0) return 0;
  return Math.abs(a - b) / denom;
}

function norm(v: Vec3): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

/** The field-diff accumulator: relative diffs against measured parity
 * scales, vectors normalized by magnitude, spectra per lane. Shared by both
 * fork protocols (camera and light). */
export class Reporter {
  readonly diffs: FieldDiff[] = [];
  readonly maxRelByField: Record<string, number> = {};
  readonly notes: string[] = [];

  field(
    bounce: number,
    field: string,
    a: number,
    b: number,
    scale: number,
    note?: string,
    denomOverride?: number,
  ): void {
    const rel = relDiff(a, b, denomOverride);
    const prev = this.maxRelByField[field] ?? 0;
    if (rel > prev) this.maxRelByField[field] = rel;
    this.diffs.push({
      bounce,
      field,
      a,
      b,
      relDiff: rel,
      ulpGap: ulpDiff32(a, b),
      flagged: rel > scale,
      ...(note !== undefined ? { note } : {}),
    });
  }

  /** Vector components are normalized by the vector magnitude, not per
   * component — a coordinate near zero (a wall on an axis plane) must not
   * inflate an absolute wobble into a fake relative alarm. */
  vec(bounce: number, field: string, a: Vec3, b: Vec3, scale: number): void {
    const denom = Math.max(norm(a), norm(b));
    this.field(bounce, `${field}.x`, a.x, b.x, scale, undefined, denom);
    this.field(bounce, `${field}.y`, a.y, b.y, scale, undefined, denom);
    this.field(bounce, `${field}.z`, a.z, b.z, scale, undefined, denom);
  }

  spectral(
    bounce: number,
    field: string,
    a: readonly [number, number, number, number],
    b: readonly [number, number, number, number],
    scale: number,
  ): void {
    for (let lane = 0; lane < 4; lane++) {
      this.field(bounce, `${field}[${lane}]`, a[lane]!, b[lane]!, scale);
    }
  }
}

function fork(
  kind: ForkKind,
  bounce: number,
  comparands: Record<string, number | string | null>,
  ulpGap: number | null,
  description: string,
): Fork {
  return { kind, bounce, comparands, ulpGap, description };
}

/** Compare two transcripts of the same path identity under the fork
 * protocol. Returns the first structural fork (or null) plus the pre-fork
 * field diffs. */
export function compareTranscripts(
  a: PathTranscript,
  b: PathTranscript,
  options: CompareOptions = {},
): ForkReport {
  const r = new Reporter();
  r.spectral(-1, 'lambdas', a.lambdas, b.lambdas, SCALE_PDF);
  r.field(-1, 'pdfSum', a.pdfSum, b.pdfSum, SCALE_PDF);

  const bounceCount = Math.max(a.bounces.length, b.bounces.length);
  let compared = 0;
  let found: Fork | null = null;

  for (let i = 0; i < bounceCount && found === null; i++) {
    const ba = a.bounces[i];
    const bb = b.bounces[i];
    if (!ba || !bb) {
      // One side stopped without a recorded structural cause — every honest
      // termination (miss / absorbed / roulette) is caught below before the
      // entry disappears, so reaching here means an incomplete transcript.
      found = fork(
        'survival',
        i,
        { aTerminal: a.terminal, bTerminal: b.terminal },
        null,
        `side ${ba ? 'b' : 'a'} has no bounce ${i} entry and no recorded termination — incomplete transcript`,
      );
      break;
    }
    compared++;
    found = compareBounce(ba, bb, i, r, options);
  }

  if (found === null && a.terminal !== b.terminal) {
    const lastBounce = bounceCount - 1;
    if (options.maxDepth !== undefined && lastBounce === options.maxDepth - 1) {
      r.notes.push(
        `terminal kinds differ at the depth limit (a: ${a.terminal}, b: ${b.terminal}) — ` +
          `expected engine semantics, not a fork (the final extension cannot contribute)`,
      );
    } else {
      found = fork(
        'survival',
        lastBounce,
        { aTerminal: a.terminal, bTerminal: b.terminal },
        null,
        `paths ended for different reasons: a ${a.terminal}, b ${b.terminal}`,
      );
    }
  }

  return {
    fork: found,
    diffs: r.diffs,
    maxRelByField: r.maxRelByField,
    comparedBounces: compared,
    notes: r.notes,
  };
}

/** One bounce under the protocol: structural comparands in decision order
 * (hit → lobe/event → roulette), field diffs for whatever agreed. Returns
 * the fork if this bounce forked. */
function compareBounce(
  ba: BounceTranscript,
  bb: BounceTranscript,
  i: number,
  r: Reporter,
  options: CompareOptions,
): Fork | null {
  // --- Intersection comparand.
  if ((ba.hit === null) !== (bb.hit === null)) {
    const hitSide = ba.hit ? 'a' : 'b';
    const hit = (ba.hit ?? bb.hit)!;
    return fork(
      'intersection',
      i,
      {
        aResult: ba.hit ? `hit prim ${ba.hit.prim} at t=${ba.hit.t}` : 'miss',
        bResult: bb.hit ? `hit prim ${bb.hit.prim} at t=${bb.hit.t}` : 'miss',
        prim: hit.prim,
        t: hit.t,
      },
      null,
      `hit/miss fork: side ${hitSide} hits prim ${hit.prim} at t=${hit.t}, the other escapes`,
    );
  }
  if (ba.hit === null || bb.hit === null) return null; // both missed: paths over, agree
  if (ba.hit.prim !== bb.hit.prim) {
    return fork(
      'intersection',
      i,
      {
        aPrim: ba.hit.prim,
        aT: ba.hit.t,
        bPrim: bb.hit.prim,
        bT: bb.hit.t,
      },
      ulpDiff32(ba.hit.t, bb.hit.t),
      `intersection fork: a hits prim ${ba.hit.prim} (t=${ba.hit.t}), b hits prim ${bb.hit.prim} (t=${bb.hit.t})`,
    );
  }
  r.field(i, 'hit.t', ba.hit.t, bb.hit.t, SCALE_POSITION);
  r.vec(i, 'hit.position', ba.hit.position, bb.hit.position, SCALE_POSITION);
  r.vec(i, 'hit.normal', ba.hit.normal, bb.hit.normal, SCALE_POSITION);
  if (ba.hit.secondTriangle !== bb.hit.secondTriangle) {
    // Same quad, other triangle: a sub-primitive intersection fork (the
    // normals differ on a non-planar quad).
    return fork(
      'intersection',
      i,
      {
        prim: ba.hit.prim,
        aTriangle: ba.hit.secondTriangle ? 1 : 0,
        bTriangle: bb.hit.secondTriangle ? 1 : 0,
        aT: ba.hit.t,
        bT: bb.hit.t,
      },
      ulpDiff32(ba.hit.t, bb.hit.t),
      `triangle fork on quad ${ba.hit.prim}: sides hit different halves`,
    );
  }

  // --- Emissive and NEE: contributions, not structure. Presence mismatches
  // are flagged diffs (they change radiance, not the path's shape).
  if ((ba.emissive === null) !== (bb.emissive === null)) {
    r.notes.push(
      `bounce ${i}: emissive contribution present only on side ${ba.emissive ? 'a' : 'b'}`,
    );
  } else if (ba.emissive && bb.emissive) {
    r.field(i, 'emissive.misWeight', ba.emissive.misWeight, bb.emissive.misWeight, SCALE_VALUE);
    if (ba.emissive.pdfLightSolidAngle !== null && bb.emissive.pdfLightSolidAngle !== null) {
      const loosened = options.wavefrontB === true;
      r.field(
        i,
        'emissive.pdfLightSolidAngle',
        ba.emissive.pdfLightSolidAngle,
        bb.emissive.pdfLightSolidAngle,
        loosened ? SCALE_PDF_OFFSET_ORIGIN : SCALE_PDF,
        loosened
          ? 'offset-origin approximation (wavefront record position): loosened scale'
          : undefined,
      );
    }
    r.spectral(
      i,
      'emissive.contribution',
      ba.emissive.contribution,
      bb.emissive.contribution,
      SCALE_VALUE,
    );
  }
  if ((ba.nee === null) !== (bb.nee === null)) {
    r.notes.push(`bounce ${i}: NEE attempted only on side ${ba.nee ? 'a' : 'b'}`);
  } else if (ba.nee && bb.nee) {
    r.vec(i, 'nee.lightPoint', ba.nee.lightPoint, bb.nee.lightPoint, SCALE_POSITION);
    r.field(i, 'nee.pdfArea', ba.nee.pdfArea, bb.nee.pdfArea, SCALE_PDF);
    r.field(i, 'nee.cosLight', ba.nee.cosLight, bb.nee.cosLight, SCALE_POSITION);
    if (ba.nee.occluded !== bb.nee.occluded) {
      r.notes.push(
        `bounce ${i}: NEE visibility disagrees (a ${String(ba.nee.occluded)}, b ${String(bb.nee.occluded)}) — a shadow-ray threshold divergence`,
      );
    } else if (ba.nee.pdfSolidAngle !== null && bb.nee.pdfSolidAngle !== null) {
      r.field(i, 'nee.pdfSolidAngle', ba.nee.pdfSolidAngle, bb.nee.pdfSolidAngle, SCALE_PDF);
      r.field(i, 'nee.misWeight', ba.nee.misWeight!, bb.nee.misWeight!, SCALE_VALUE);
      r.spectral(i, 'nee.contribution', ba.nee.contribution!, bb.nee.contribution!, SCALE_VALUE);
    }
  }

  // --- Extension event (skipped at the depth limit: the wavefront engines
  // stop before sampling an extension that could never be traced).
  const finalBounce = options.maxDepth !== undefined && i === options.maxDepth - 1;
  if (finalBounce) {
    if ((ba.event === null) !== (bb.event === null)) {
      r.notes.push(
        `bounce ${i} (depth limit): extension sampled only on side ${ba.event ? 'a' : 'b'} — expected engine semantics, not compared`,
      );
    }
    return null;
  }
  if ((ba.event === null) !== (bb.event === null)) {
    return fork(
      'survival',
      i,
      { aEvent: ba.event?.kind ?? 'none', bEvent: bb.event?.kind ?? 'none' },
      null,
      `extension exists only on side ${ba.event ? 'a' : 'b'}`,
    );
  }
  if (ba.event === null || bb.event === null) return null;
  if (ba.event.kind === 'absorbed' || bb.event.kind === 'absorbed') {
    if (ba.event.kind !== bb.event.kind) {
      return fork(
        'survival',
        i,
        { aEvent: ba.event.kind, bEvent: bb.event.kind },
        null,
        `survival fork: side ${ba.event.kind === 'absorbed' ? 'a' : 'b'} absorbed, the other continued`,
      );
    }
    return null; // both absorbed: paths over, agree
  }
  if (ba.event.kind !== bb.event.kind) {
    return fork(
      'lobe',
      i,
      { aEvent: ba.event.kind, bEvent: bb.event.kind },
      null,
      `event-kind fork: a ${ba.event.kind}, b ${bb.event.kind} (same primitive — check material decode)`,
    );
  }
  if (ba.event.kind === 'delta' && bb.event.kind === 'delta') {
    if (ba.event.lobe !== bb.event.lobe) {
      const uLobe = ba.event.uLobe ?? bb.event.uLobe;
      return fork(
        'lobe',
        i,
        {
          uLobe: uLobe ?? null,
          aLobe: ba.event.lobe,
          aFresnelF: ba.event.fresnelF,
          bLobe: bb.event.lobe,
          bFresnelF: bb.event.fresnelF,
        },
        ba.event.fresnelF !== null && bb.event.fresnelF !== null
          ? ulpDiff32(ba.event.fresnelF, bb.event.fresnelF)
          : null,
        `lobe fork: u=${String(uLobe)} chose ${ba.event.lobe} on a (F=${String(ba.event.fresnelF)}) ` +
          `and ${bb.event.lobe} on b (F=${String(bb.event.fresnelF)})`,
      );
    }
    if (ba.event.uLobe !== null && bb.event.uLobe !== null) {
      // The decision input is specified bit-exact (design/06); disagreement
      // here is a sampling-bridge bug, worth shouting about.
      if (ulpDiff32(ba.event.uLobe, bb.event.uLobe) !== 0) {
        r.notes.push(
          `bounce ${i}: uLobe differs across the bridge (${ba.event.uLobe} vs ${bb.event.uLobe}) — the bit-exact contract is broken`,
        );
      }
      if (ba.event.fresnelF !== null && bb.event.fresnelF !== null) {
        r.field(i, 'event.fresnelF', ba.event.fresnelF, bb.event.fresnelF, SCALE_PDF);
      }
    }
    r.vec(i, 'event.wi', ba.event.wi, bb.event.wi, SCALE_POSITION);
  } else if (ba.event.kind === 'continuous' && bb.event.kind === 'continuous') {
    r.vec(i, 'event.wi', ba.event.wi, bb.event.wi, SCALE_POSITION);
    r.field(i, 'event.pdfSolidAngle', ba.event.pdfSolidAngle, bb.event.pdfSolidAngle, SCALE_PDF);
  }
  if (ba.throughputAfter && bb.throughputAfter) {
    r.spectral(i, 'throughputAfter', ba.throughputAfter, bb.throughputAfter, SCALE_VALUE);
  }

  // --- Roulette comparand.
  if ((ba.roulette === null) !== (bb.roulette === null)) {
    return fork(
      'roulette',
      i,
      { aRan: ba.roulette !== null ? 1 : 0, bRan: bb.roulette !== null ? 1 : 0 },
      null,
      `roulette ran only on side ${ba.roulette ? 'a' : 'b'}`,
    );
  }
  if (ba.roulette && bb.roulette) {
    if (ba.roulette.survived !== bb.roulette.survived) {
      return fork(
        'roulette',
        i,
        {
          u: ba.roulette.u,
          aQ: ba.roulette.q,
          bQ: bb.roulette.q,
          aSurvived: ba.roulette.survived ? 1 : 0,
          bSurvived: bb.roulette.survived ? 1 : 0,
        },
        ulpDiff32(ba.roulette.q, bb.roulette.q),
        `roulette fork: u=${ba.roulette.u} vs q_a=${ba.roulette.q}, q_b=${bb.roulette.q}`,
      );
    }
    r.field(i, 'roulette.q', ba.roulette.q, bb.roulette.q, SCALE_VALUE);
  }
  return null;
}
