// The path-record vocabulary (design/07 amendment): the Layer-2 schema that
// observers *produce* and everything downstream — the fork protocol, the
// image view, the future physical-path exporter — *consumes*. One shape for
// both path families (they differ only in the endpoint block, design/09
// decision 1); connections are a kind-tagged union extended per algorithm.
//
// Layering (design/07 amendment): a PathIdentity is a complete lossless
// representation of the whole path (the replay invariant), so every
// extensional record here is a *cache*, re-derivable at any fidelity — never
// a source of truth. World-space throughout, so the geometry falls out: the
// subpath is a polyline, connections are segments off it. Failed connections
// are recorded, not dropped — an occluded shadow ray is data.

import type { Ray } from '../geometry/primitives';
import type { Vec3 } from '../geometry/vec';
import { add, scale } from '../geometry/vec';
import type { SampleKey } from '../sampling';
import type { Spectral4 } from '../spectral';
import type {
  EmissiveTranscript,
  EventTranscript,
  HitTranscript,
  Lambda4,
  NeeTranscript,
  PathTranscript,
  RouletteTranscript,
  TerminalKind,
} from './transcript';

/** Bump on any shape change — exported datasets carry it. */
export const PATH_SCHEMA_VERSION = 1;

export type PathFamily = 'camera' | 'light';

/** The intensional path: family + SampleKey. For the light family
 * (pixelX, pixelY) is a slot index and sampleIndex is the wave (design/09
 * decision 2). This is Layer 1 — losslessly re-derives the whole path. */
export interface PathIdentity {
  readonly family: PathFamily;
  readonly key: SampleKey;
}

/** A vertex's scatter decision — the shared event vocabulary, identical in
 * meaning to the camera transcript's. */
export type ScatterEvent = EventTranscript;

/** One vertex along a subpath walk. */
export interface VertexRecord {
  /** 0-based along the walk. */
  readonly index: number;
  /** null = the walk's ray escaped (miss); the walk ends. */
  readonly hit: HitTranscript | null;
  /** null when never reached (after a miss, or at the depth limit). */
  readonly event: ScatterEvent | null;
  readonly throughputAfter: Spectral4 | null;
  readonly roulette: RouletteTranscript | null;
}

/** A camera splat (t = 1) — the light tracer's only connection kind today.
 * `valid` false: the vertex projected outside frame or behind the pinhole.
 * `occluded` null: not tested (invalid, or cosVertex ≤ 0). `contribution`
 * null: nothing deposited. `fromVertex` −1 marks the emission vertex itself
 * (splat₀). filmX/filmY are the continuous coordinates the pixel was floored
 * from — the binning comparand. */
export interface CameraConnectionRecord {
  readonly kind: 'camera';
  readonly fromVertex: number;
  readonly valid: boolean;
  readonly filmX: number;
  readonly filmY: number;
  readonly pixelX: number;
  readonly pixelY: number;
  readonly toCamera: Vec3;
  readonly distance: number;
  readonly cosTheta: number;
  readonly cosVertex: number;
  readonly importance: number;
  readonly occluded: boolean | null;
  readonly contribution: Spectral4 | null;
}

/** NEE (s = 1) — the camera tracer's sampled-light connection. Carries the
 * transcript verbatim so the camera→schema converter is lossless. */
export interface NeeConnectionRecord {
  readonly kind: 'nee';
  readonly fromVertex: number;
  readonly nee: NeeTranscript;
}

/** The emissive hit (s = 0) — a subpath vertex landing on a light. Not a
 * segment (it is a vertex property); carried for losslessness. */
export interface EmissiveConnectionRecord {
  readonly kind: 'emissive-hit';
  readonly atVertex: number;
  readonly emissive: EmissiveTranscript;
}

/** The extensible connection union. Future kinds: 'vertex-vertex' (BDPT),
 * 'merge' (photon/VCM), 'manifold' (manifold NEE, with a solver trail). */
export type ConnectionRecord =
  CameraConnectionRecord | NeeConnectionRecord | EmissiveConnectionRecord;

/** The family-specific origin block (design/09 decision 1: the endpoint
 * block). Camera paths read the base axes as film jitter + lens; light paths
 * read the same axes as emission position + direction. */
export type EndpointHeader =
  | { readonly kind: 'camera'; readonly ray: Ray; readonly jitter: readonly [number, number] }
  | {
      readonly kind: 'light';
      readonly emissionPoint: Vec3;
      readonly emissionNormal: Vec3;
      readonly emissionDirection: Vec3;
      readonly pdfArea: number;
    };

/** The Layer-2 record: one subpath and its connections. */
export interface PathRecord {
  readonly schema: typeof PATH_SCHEMA_VERSION;
  readonly identity: PathIdentity;
  readonly lambdas: Lambda4;
  readonly pdfSum: number;
  readonly endpoint: EndpointHeader;
  readonly vertices: readonly VertexRecord[];
  readonly connections: readonly ConnectionRecord[];
  readonly terminal: TerminalKind;
  /** Camera family: the path's radiance. Light family: 0 — the light
   * tracer's contributions live on the connection records. */
  readonly radiance: Spectral4;
  /** The raw primary-sample-space consumption (CPU side only). */
  readonly samples?: readonly { readonly axis: number; readonly value: number }[];
}

/** Lossless map of the existing camera transcript into the schema — so every
 * downstream consumer speaks one vocabulary without the camera transcript
 * pipeline changing (the PT hash gates stay valid; design/07 amendment
 * decision 1). */
export function fromCameraTranscript(t: PathTranscript): PathRecord {
  const vertices: VertexRecord[] = t.bounces.map((b) => ({
    index: b.bounce,
    hit: b.hit,
    event: b.event,
    throughputAfter: b.throughputAfter,
    roulette: b.roulette,
  }));
  const connections: ConnectionRecord[] = [];
  for (const b of t.bounces) {
    if (b.emissive) {
      connections.push({ kind: 'emissive-hit', atVertex: b.bounce, emissive: b.emissive });
    }
    if (b.nee) {
      connections.push({ kind: 'nee', fromVertex: b.bounce, nee: b.nee });
    }
  }
  // Recover the film jitter from the raw sample transcript when present
  // (axes 0/1 = FilmX/FilmY); the camera ray already encodes it either way.
  const jitterX = t.samples?.find((s) => s.axis === 0)?.value ?? 0;
  const jitterY = t.samples?.find((s) => s.axis === 1)?.value ?? 0;
  return {
    schema: PATH_SCHEMA_VERSION,
    identity: { family: 'camera', key: t.key },
    lambdas: t.lambdas,
    pdfSum: t.pdfSum,
    endpoint: { kind: 'camera', ray: t.cameraRay, jitter: [jitterX, jitterY] },
    vertices,
    connections,
    terminal: t.terminal,
    radiance: t.radiance,
    ...(t.samples ? { samples: t.samples } : {}),
  };
}

/** A connection drawn as a world-space segment, for the physical-path
 * exporter and the image overlay. */
export interface GeometrySegment {
  readonly from: Vec3;
  readonly to: Vec3;
  readonly kind: ConnectionRecord['kind'];
  readonly occluded: boolean | null;
  readonly contribution: Spectral4 | null;
}

export interface GeometryView {
  readonly family: PathFamily;
  /** The subpath as a polyline: origin, then each hit position. */
  readonly walk: readonly Vec3[];
  /** One segment per connection with a spatial extent (camera splats, NEE);
   * emissive hits are vertex properties, not segments, and are omitted. */
  readonly connections: readonly GeometrySegment[];
}

/** The geometry view (design/07 amendment Layer 3): pure, stores nothing —
 * the seed of the "render the paths in space" exporter. */
export function geometryView(r: PathRecord): GeometryView {
  const origin = r.endpoint.kind === 'camera' ? r.endpoint.ray.origin : r.endpoint.emissionPoint;
  const walk: Vec3[] = [origin];
  for (const v of r.vertices) {
    if (v.hit) walk.push(v.hit.position);
  }
  const vertexPosition = (index: number): Vec3 | null => {
    if (index === -1) return origin;
    return r.vertices[index]?.hit?.position ?? null;
  };
  const segments: GeometrySegment[] = [];
  for (const c of r.connections) {
    if (c.kind === 'emissive-hit') continue; // a vertex property, not a segment
    if (c.kind === 'camera') {
      const from = vertexPosition(c.fromVertex);
      if (!from) continue;
      segments.push({
        from,
        to: add(from, scale(c.toCamera, c.distance)),
        kind: 'camera',
        occluded: c.occluded,
        contribution: c.contribution,
      });
    } else {
      const from = vertexPosition(c.fromVertex);
      if (!from) continue;
      segments.push({
        from,
        to: c.nee.lightPoint,
        kind: 'nee',
        occluded: c.nee.occluded,
        contribution: c.nee.contribution,
      });
    }
  }
  return { family: r.identity.family, walk, connections: segments };
}
