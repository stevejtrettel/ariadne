// The GPU light-trace buffer layout (design/07 amendment): the light
// microscope's dump format. Distinct from the camera trace-layout.ts — the
// per-vertex shape carries a full camera-connection record where the camera
// path carries emissive + NEE. Same disciplines: TS is the byte authority;
// every vec4 has exactly one writer per path; every logical record carries a
// status lane so a poisoned buffer decodes to "never written", never garbage.
//
// Emits LIGHT_TRACE_* constants (distinct names from the camera TRACE_*, since
// both snippets are assembled into the light shader) consumed by the
// light_trace_* writers in light-trace.wgsl.
//
// Lane table — header (vec4 index):
//   H0 lambdas
//   H1 pdfSum, pdfArea, cos0, headerStatus(u32:1 written)
//   H2 emissionPoint.xyz, -
//   H3 emissionNormal.xyz, -
//   H4 emissionDirection.xyz, -
//   H5 splat₀ connA: connStatus(u32), filmX, filmY, distance
//   H6 splat₀ connB: pixel(u32 = py*W+px), cosTheta, importance, cosVertex
//   H7 splat₀ contribution (4 lanes, pre-λ-division)
// Per vertex (base = LIGHT_TRACE_HEADER_VEC4S + v*LIGHT_TRACE_VERTEX_VEC4S):
//   V0 hit:   t, prim(u32), secondTriangle(u32), hitStatus(u32:1 hit,2 miss)
//   V1 hit:   position.xyz, -
//   V2 hit:   normal.xyz, -
//   V3 connA: connStatus(u32), filmX, filmY, distance
//   V4 connB: pixel(u32), cosTheta, importance, cosVertex
//   V5 conn:  contribution (4 lanes)
//   V6 event: eventStatus(u32:0 none,1 cont,2 delta,3 absorbed), lobeCode(u32), uLobe, fresnelF
//   V7 event: wi.xyz, pdfSolidAngle(continuous; 0 delta)
//   V8 throughputAfter (4 lanes)
//   V9 roulette: status(u32:0 not run,1 survived,2 died), q, u, -
//
// Connection status codes (connStatus): 0 invalid/off-frame, 1 deposited,
// 2 occluded, 3 cosVertex ≤ 0. Together they decode to valid/occluded/
// contribution exactly as path-data.ts's nulling rules.

import type { Vec3 } from '../geometry/vec';
import type { SampleKey } from '../sampling';
import type { Spectral4 } from '../spectral';
import type {
  CameraConnectionRecord,
  EndpointHeader,
  PathRecord,
  ScatterEvent,
  VertexRecord,
} from '../reference/path-data';
import { PATH_SCHEMA_VERSION } from '../reference/path-data';
import type { RouletteTranscript, TerminalKind } from '../reference/transcript';

export const LIGHT_TRACE_HEADER_VEC4S = 8;
export const LIGHT_TRACE_VERTEX_VEC4S = 10;
export const LIGHT_TRACE_POISON = 0xdeadbeef;

/** Connection status codes — shared TS/WGSL. */
export const LIGHT_CONN_INVALID = 0;
export const LIGHT_CONN_DEPOSITED = 1;
export const LIGHT_CONN_OCCLUDED = 2;
export const LIGHT_CONN_COS_NEGATIVE = 3;

/** Event / roulette status codes — the decoder's half of the lane table. */
const LIGHT_EVENT_CONTINUOUS = 1;
const LIGHT_EVENT_DELTA = 2;
const LIGHT_EVENT_ABSORBED = 3;
const LIGHT_ROULETTE_SURVIVED = 1;
const LIGHT_ROULETTE_DIED = 2;

export function lightTraceBufferBytes(maxDepth: number): number {
  return (LIGHT_TRACE_HEADER_VEC4S + maxDepth * LIGHT_TRACE_VERTEX_VEC4S) * 16;
}

export function poisonLightTraceData(maxDepth: number): Uint32Array {
  const words = (LIGHT_TRACE_HEADER_VEC4S + maxDepth * LIGHT_TRACE_VERTEX_VEC4S) * 4;
  const data = new Uint32Array(words);
  data.fill(LIGHT_TRACE_POISON);
  return data;
}

export function emitLightTraceLayoutWgsl(): string {
  return `// Light-trace layout constants (emitted by light-trace-layout.ts — do not edit)
const LIGHT_TRACE_HEADER_VEC4S: u32 = ${LIGHT_TRACE_HEADER_VEC4S}u;
const LIGHT_TRACE_VERTEX_VEC4S: u32 = ${LIGHT_TRACE_VERTEX_VEC4S}u;
const LIGHT_CONN_INVALID: u32 = ${LIGHT_CONN_INVALID}u;
const LIGHT_CONN_DEPOSITED: u32 = ${LIGHT_CONN_DEPOSITED}u;
const LIGHT_CONN_OCCLUDED: u32 = ${LIGHT_CONN_OCCLUDED}u;
const LIGHT_CONN_COS_NEGATIVE: u32 = ${LIGHT_CONN_COS_NEGATIVE}u;
const LIGHT_TRACE_HIT: u32 = 1u;
const LIGHT_TRACE_MISS: u32 = 2u;
const LIGHT_EVENT_CONTINUOUS: u32 = 1u;
const LIGHT_EVENT_DELTA: u32 = 2u;
const LIGHT_EVENT_ABSORBED: u32 = 3u;
const LIGHT_LOBE_MIRROR: u32 = 1u;
const LIGHT_LOBE_REFLECT: u32 = 2u;
const LIGHT_LOBE_TRANSMIT: u32 = 3u;
const LIGHT_ROULETTE_SURVIVED: u32 = 1u;
const LIGHT_ROULETTE_DIED: u32 = 2u;
`;
}

interface DecodeContext {
  readonly key: SampleKey;
  readonly width: number;
  readonly maxDepth: number;
}

class Reader {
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

/** Decode a connection record from a (connA, connB, contribution) triple. */
function decodeConnection(
  r: Reader,
  base: number,
  fromVertex: number,
  width: number,
): CameraConnectionRecord {
  const status = r.u(base, 0);
  if (status === LIGHT_CONN_INVALID) {
    return {
      kind: 'camera',
      fromVertex,
      valid: false,
      filmX: 0,
      filmY: 0,
      pixelX: -1,
      pixelY: -1,
      toCamera: { x: 0, y: 0, z: 0 },
      distance: 0,
      cosTheta: 0,
      cosVertex: 0,
      importance: 0,
      occluded: null,
      contribution: null,
    };
  }
  const pixel = r.u(base + 1, 0);
  const occluded =
    status === LIGHT_CONN_OCCLUDED ? true : status === LIGHT_CONN_DEPOSITED ? false : null;
  return {
    kind: 'camera',
    fromVertex,
    valid: true,
    filmX: r.f(base, 1),
    filmY: r.f(base, 2),
    pixelX: pixel % width,
    pixelY: Math.floor(pixel / width),
    // Direction is not carried in the trace (the geometry view recomputes it
    // from the hit position and the camera); zeroed here.
    toCamera: { x: 0, y: 0, z: 0 },
    distance: r.f(base, 3),
    cosTheta: r.f(base + 1, 1),
    cosVertex: r.f(base + 1, 3),
    importance: r.f(base + 1, 2),
    occluded,
    contribution: status === LIGHT_CONN_DEPOSITED ? r.spectral(base + 2) : null,
  };
}

/** Decode a read-back light-trace buffer into a light-family PathRecord.
 * Throws if the header was never written (the debug uniform did not fire). */
export function decodeLightTrace(raw: Float32Array, ctx: DecodeContext): PathRecord {
  const r = new Reader(raw);
  if (r.u(1, 3) !== 1) {
    throw new Error(
      'light-trace header unwritten: the debug uniform did not reach the light kernel (poison intact)',
    );
  }
  const lambdas: readonly [number, number, number, number] = [
    r.f(0, 0),
    r.f(0, 1),
    r.f(0, 2),
    r.f(0, 3),
  ];
  const pdfSum = r.f(1, 0);
  const endpoint: EndpointHeader = {
    kind: 'light',
    emissionPoint: r.vec3(2),
    emissionNormal: r.vec3(3),
    emissionDirection: r.vec3(4),
    pdfArea: r.f(1, 1),
  };
  const connections: CameraConnectionRecord[] = [decodeConnection(r, 5, -1, ctx.width)];

  const vertices: VertexRecord[] = [];
  let terminal: TerminalKind = 'none';
  for (let v = 0; v < ctx.maxDepth; v++) {
    const base = LIGHT_TRACE_HEADER_VEC4S + v * LIGHT_TRACE_VERTEX_VEC4S;
    const hitStatus = r.u(base, 3);
    if (hitStatus !== 1 && hitStatus !== 2) break; // never reached

    if (hitStatus === 2) {
      vertices.push({ index: v, hit: null, event: null, throughputAfter: null, roulette: null });
      terminal = 'miss';
      break;
    }
    const hit = {
      prim: r.u(base, 1),
      t: r.f(base, 0),
      position: r.vec3(base + 1),
      normal: r.vec3(base + 2),
      secondTriangle: r.u(base, 2) === 1,
    };
    // Delta/back-face vertices do not attempt a camera connection. Their
    // untouched slot is poison, not an attempted-but-invalid connection.
    if (r.u(base + 3, 0) !== LIGHT_TRACE_POISON) {
      connections.push(decodeConnection(r, base + 3, v, ctx.width));
    }

    let event: ScatterEvent | null = null;
    let throughputAfter: Spectral4 | null = null;
    const eventStatus = r.u(base + 6, 0);
    if (eventStatus === LIGHT_EVENT_ABSORBED) {
      event = { kind: 'absorbed' };
      terminal = 'absorbed';
      vertices.push({ index: v, hit, event, throughputAfter: null, roulette: null });
      break;
    }
    if (eventStatus === LIGHT_EVENT_CONTINUOUS || eventStatus === LIGHT_EVENT_DELTA) {
      const wi = r.vec3(base + 7);
      if (eventStatus === LIGHT_EVENT_CONTINUOUS) {
        event = { kind: 'continuous', wi, pdfSolidAngle: r.f(base + 7, 3) };
      } else {
        const lobeCode = r.u(base + 6, 1);
        const lobe = lobeCode === 1 ? 'mirror' : lobeCode === 2 ? 'reflect' : 'transmit';
        event = {
          kind: 'delta',
          wi,
          lobe,
          uLobe: lobeCode >= 2 ? r.f(base + 6, 2) : null,
          fresnelF: lobeCode >= 2 ? r.f(base + 6, 3) : null,
        };
      }
      throughputAfter = r.spectral(base + 8);
    }

    let roulette: RouletteTranscript | null = null;
    const rouletteStatus = r.u(base + 9, 0);
    if (rouletteStatus === LIGHT_ROULETTE_SURVIVED || rouletteStatus === LIGHT_ROULETTE_DIED) {
      roulette = { q: r.f(base + 9, 1), u: r.f(base + 9, 2), survived: rouletteStatus === 1 };
    }
    vertices.push({ index: v, hit, event, throughputAfter, roulette });
    if (rouletteStatus === LIGHT_ROULETTE_DIED) {
      terminal = 'roulette';
      break;
    }
    if (v === ctx.maxDepth - 1) terminal = 'maxDepth';
  }

  return {
    schema: PATH_SCHEMA_VERSION,
    identity: { family: 'light', key: ctx.key },
    lambdas,
    pdfSum,
    endpoint,
    vertices,
    connections,
    terminal,
    radiance: [0, 0, 0, 0],
  };
}
