// The GPU trace buffer's layout: the path microscope's dump format
// (design/07). One small header plus maxDepth fixed-size bounce entries,
// all vec4-granular. Discipline mirrors record-layout.ts: this file is the
// TypeScript authority on the layout; the WGSL side receives the emitted
// constants below and the writer helpers in trace.wgsl follow the same lane
// table. Every vec4 has exactly one writer per path (no read-modify-write),
// and every logical record carries a status lane, so a poisoned buffer
// (trace_poison pattern) decodes to "never written" rather than garbage —
// the milestone-0 poison lesson applied from day one.
//
// Lane table (vec4 index within one bounce entry, base = 3 + bounce*13):
//   B0  hit:      t, prim(u32), secondTriangle(u32), hitStatus(u32: 1 hit, 2 miss)
//   B1  hit:      position.xyz, —
//   B2  hit:      normal.xyz, —
//   B3  emissive: status(u32: 1 recorded), misWeight, pdfLightSolidAngle, pdfValid(1/0)
//   B4  emissive: contribution lanes
//   B5  nee:      status(u32: 1 attempted), cosLight, pdfArea, occludedCode(u32: 0 untested, 1 visible, 2 blocked)
//   B6  nee:      lightPoint.xyz, pdfSolidAngle
//   B7  nee:      misWeight, cosSurface, —, —
//   B8  nee:      contribution lanes
//   B9  event:    status(u32: 0 none, 1 continuous, 2 delta, 3 absorbed),
//                 lobeCode(u32: 0 none, 1 mirror, 2 reflect, 3 transmit), uLobe, fresnelF
//   B10 event:    wi.xyz, pdfSolidAngle(continuous; 0 for delta)
//   B11 event:    throughputAfter lanes
//   B12 roulette: status(u32: 0 not run, 1 survived, 2 died), q, u, —
// Header (vec4 index):
//   H0  lambdas
//   H1  pdfSum, jitterX, jitterY, headerStatus(u32: 1 written)
//   H2  cameraDirection.xyz, —

import type { Vec3 } from '../geometry/vec';
import type { SampleKey } from '../sampling';
import type { Spectral4 } from '../spectral';
import type {
  BounceTranscript,
  EventTranscript,
  PathTranscript,
  TerminalKind,
} from '../reference/transcript';

export const TRACE_HEADER_VEC4S = 3;
export const TRACE_BOUNCE_VEC4S = 13;

/** Buffer size in bytes for a given max depth. */
export function traceBufferBytes(maxDepth: number): number {
  return (TRACE_HEADER_VEC4S + maxDepth * TRACE_BOUNCE_VEC4S) * 16;
}

/** The poison word: unwritten lanes hold this pattern; every status decode
 * checks membership in its valid code set first. */
export const TRACE_POISON = 0xdeadbeef;

/** WGSL constants for the same layout — assembled ahead of trace.wgsl. */
export function emitTraceLayoutWgsl(): string {
  return `// Trace-buffer layout constants (emitted by trace-layout.ts — do not edit)
const TRACE_HEADER_VEC4S: u32 = ${TRACE_HEADER_VEC4S}u;
const TRACE_BOUNCE_VEC4S: u32 = ${TRACE_BOUNCE_VEC4S}u;
const TRACE_HIT: u32 = 1u;
const TRACE_MISS: u32 = 2u;
const TRACE_EVENT_CONTINUOUS: u32 = 1u;
const TRACE_EVENT_DELTA: u32 = 2u;
const TRACE_EVENT_ABSORBED: u32 = 3u;
const TRACE_LOBE_MIRROR: u32 = 1u;
const TRACE_LOBE_REFLECT: u32 = 2u;
const TRACE_LOBE_TRANSMIT: u32 = 3u;
const TRACE_NEE_UNTESTED: u32 = 0u;
const TRACE_NEE_VISIBLE: u32 = 1u;
const TRACE_NEE_BLOCKED: u32 = 2u;
const TRACE_ROULETTE_SURVIVED: u32 = 1u;
const TRACE_ROULETTE_DIED: u32 = 2u;
`;
}

/** Poison an ArrayBuffer-backed staging array before upload. */
export function poisonTraceData(maxDepth: number): Uint32Array {
  const words = (TRACE_HEADER_VEC4S + maxDepth * TRACE_BOUNCE_VEC4S) * 4;
  const data = new Uint32Array(words);
  data.fill(TRACE_POISON);
  return data;
}

interface DecodeContext {
  readonly key: SampleKey;
  readonly cameraOrigin: Vec3;
  readonly maxDepth: number;
}

class TraceReader {
  private readonly f32: Float32Array;
  private readonly u32: Uint32Array;

  constructor(raw: Float32Array) {
    this.f32 = raw;
    this.u32 = new Uint32Array(raw.buffer, raw.byteOffset, raw.length);
  }

  f(vec4: number, lane: number): number {
    return this.f32[vec4 * 4 + lane]!;
  }

  u(vec4: number, lane: number): number {
    return this.u32[vec4 * 4 + lane]!;
  }

  vec3(vec4: number): Vec3 {
    return { x: this.f(vec4, 0), y: this.f(vec4, 1), z: this.f(vec4, 2) };
  }

  spectral(vec4: number): Spectral4 {
    return [this.f(vec4, 0), this.f(vec4, 1), this.f(vec4, 2), this.f(vec4, 3)];
  }
}

/** Decode a read-back trace buffer into the shared transcript type. Throws
 * if the header was never written — the debug plumbing did not fire. */
export function decodeTrace(raw: Float32Array, ctx: DecodeContext): PathTranscript {
  const r = new TraceReader(raw);
  if (r.u(1, 3) !== 1) {
    throw new Error(
      'trace header unwritten: the debug uniform did not reach the kernel (poison intact)',
    );
  }
  const lambdas: readonly [number, number, number, number] = [
    r.f(0, 0),
    r.f(0, 1),
    r.f(0, 2),
    r.f(0, 3),
  ];
  const pdfSum = r.f(1, 0);
  const cameraRay = {
    origin: ctx.cameraOrigin,
    direction: r.vec3(2),
  };

  const bounces: BounceTranscript[] = [];
  let terminal: TerminalKind = 'none';
  let radiance: [number, number, number, number] = [0, 0, 0, 0];

  for (let bounce = 0; bounce < ctx.maxDepth; bounce++) {
    const base = TRACE_HEADER_VEC4S + bounce * TRACE_BOUNCE_VEC4S;
    const hitStatus = r.u(base, 3);
    if (hitStatus !== 1 && hitStatus !== 2) break; // never reached

    const entry: BounceTranscript = {
      bounce,
      hit: null,
      emissive: null,
      nee: null,
      event: null,
      throughputAfter: null,
      roulette: null,
    };

    if (hitStatus === 2) {
      terminal = 'miss';
      bounces.push(entry);
      break;
    }
    entry.hit = {
      prim: r.u(base, 1),
      t: r.f(base, 0),
      position: r.vec3(base + 1),
      normal: r.vec3(base + 2),
      secondTriangle: r.u(base, 2) === 1,
    };

    if (r.u(base + 3, 0) === 1) {
      const contribution = r.spectral(base + 4);
      entry.emissive = {
        misWeight: r.f(base + 3, 1),
        pdfLightSolidAngle: r.f(base + 3, 3) === 1 ? r.f(base + 3, 2) : null,
        contribution,
      };
      radiance = addLanes(radiance, contribution);
    }

    if (r.u(base + 5, 0) === 1) {
      const occludedCode = r.u(base + 5, 3);
      const visible = occludedCode === 1;
      const contribution = visible ? r.spectral(base + 8) : null;
      entry.nee = {
        lightPoint: r.vec3(base + 6),
        pdfArea: r.f(base + 5, 2),
        cosLight: r.f(base + 5, 1),
        occluded: occludedCode === 0 ? null : occludedCode === 2,
        pdfSolidAngle: visible ? r.f(base + 6, 3) : null,
        misWeight: visible ? r.f(base + 7, 0) : null,
        contribution,
      };
      if (contribution) radiance = addLanes(radiance, contribution);
    }

    const eventStatus = r.u(base + 9, 0);
    if (eventStatus === 3) {
      entry.event = { kind: 'absorbed' };
      terminal = 'absorbed';
      bounces.push(entry);
      break;
    }
    if (eventStatus === 1 || eventStatus === 2) {
      const wi = r.vec3(base + 10);
      if (eventStatus === 1) {
        entry.event = { kind: 'continuous', wi, pdfSolidAngle: r.f(base + 10, 3) };
      } else {
        const lobeCode = r.u(base + 9, 1);
        const lobe = lobeCode === 1 ? 'mirror' : lobeCode === 2 ? 'reflect' : 'transmit';
        entry.event = {
          kind: 'delta',
          wi,
          lobe,
          uLobe: lobeCode >= 2 ? r.f(base + 9, 2) : null,
          fresnelF: lobeCode >= 2 ? r.f(base + 9, 3) : null,
        } satisfies EventTranscript;
      }
      entry.throughputAfter = r.spectral(base + 11);
    }

    const rouletteStatus = r.u(base + 12, 0);
    if (rouletteStatus === 1 || rouletteStatus === 2) {
      entry.roulette = {
        q: r.f(base + 12, 1),
        u: r.f(base + 12, 2),
        survived: rouletteStatus === 1,
      };
      if (rouletteStatus === 2) {
        terminal = 'roulette';
        bounces.push(entry);
        break;
      }
    }

    bounces.push(entry);
    if (bounce === ctx.maxDepth - 1) terminal = 'maxDepth';
  }

  return {
    key: ctx.key,
    lambdas,
    pdfSum,
    cameraRay,
    bounces,
    terminal,
    radiance,
  };
}

function addLanes(
  a: [number, number, number, number],
  b: Spectral4,
): [number, number, number, number] {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]];
}
