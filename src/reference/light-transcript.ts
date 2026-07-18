// The light path producer's glue (design/07 amendment): observer hooks
// threaded through traceLightPath, and the builder that assembles a
// light-family PathRecord from them. Mirrors transcript.ts's
// PathObserver/TranscriptBuilder for the light walk. Every hook receives a
// value the tracer already computed; an absent observer changes nothing (the
// no-observer gate: the LT twin bridge numbers must not move).

import type { Vec3 } from '../geometry/vec';
import type { Spectral4 } from '../spectral';
import type {
  CameraConnectionRecord,
  EndpointHeader,
  PathIdentity,
  PathRecord,
  ScatterEvent,
  VertexRecord,
} from './path-data';
import { PATH_SCHEMA_VERSION } from './path-data';
import type { HitTranscript, Lambda4, RouletteTranscript, TerminalKind } from './transcript';

/** The observation context passed into traceLightPath: the hooks plus the
 * two facts the tracer does not otherwise hold (the path identity and the
 * wavelength-pdf sum). One optional bundle keeps the tracer's signature and
 * the no-observer path clean. */
export interface LightObservation {
  readonly hooks: LightPathObserver;
  readonly identity: PathIdentity;
  readonly pdfSum: number;
}

/** Observation hooks threaded through traceLightPath. Every method optional;
 * every argument a value the tracer already computed. The camera-connection
 * hooks fire for *every* attempt — deposited, occluded, cos ≤ 0, or
 * out-of-frame — each a distinct record (a failed connection is data). */
export interface LightPathObserver {
  emissionBegin?(
    id: PathIdentity,
    lambdas: Lambda4,
    pdfSum: number,
    point: Vec3,
    normal: Vec3,
    pdfArea: number,
  ): void;
  /** splat₀: the emission vertex's own camera connection (fromVertex −1). */
  emissionConnection?(connection: CameraConnectionRecord): void;
  emissionDirection?(direction: Vec3): void;
  vertexBegin?(index: number): void;
  hit?(hit: HitTranscript): void;
  miss?(): void;
  /** A surface vertex's camera-connection attempt. */
  cameraConnection?(connection: CameraConnectionRecord): void;
  event?(event: ScatterEvent): void;
  throughputAfter?(throughput: Spectral4): void;
  roulette?(roulette: RouletteTranscript): void;
  terminal?(kind: TerminalKind): void;
  end?(): void;
}

/** Assembles a light-family PathRecord from the observer hooks. One builder
 * per slot; `record` is valid after `end` has fired. */
export class LightTranscriptBuilder implements LightPathObserver {
  private identity: PathIdentity | null = null;
  private lambdas: Lambda4 | null = null;
  private pdfSum = 0;
  private endpoint: EndpointHeader | null = null;
  private emissionPoint: Vec3 | null = null;
  private emissionNormal: Vec3 | null = null;
  private pdfArea = 0;
  private vertices: VertexRecord[] = [];
  private connections: CameraConnectionRecord[] = [];
  private terminalKind: TerminalKind = 'none';

  private get current(): VertexRecord {
    const entry = this.vertices[this.vertices.length - 1];
    if (!entry) throw new Error('light observer hook fired before vertexBegin');
    return entry;
  }

  emissionBegin(
    id: PathIdentity,
    lambdas: Lambda4,
    pdfSum: number,
    point: Vec3,
    normal: Vec3,
    pdfArea: number,
  ): void {
    this.identity = id;
    this.lambdas = lambdas;
    this.pdfSum = pdfSum;
    this.emissionPoint = point;
    this.emissionNormal = normal;
    this.pdfArea = pdfArea;
    this.vertices = [];
    this.connections = [];
    this.terminalKind = 'none';
    this.endpoint = null;
  }

  emissionConnection(connection: CameraConnectionRecord): void {
    this.connections.push(connection);
  }

  emissionDirection(direction: Vec3): void {
    if (!this.emissionPoint || !this.emissionNormal) {
      throw new Error('emissionDirection before emissionBegin');
    }
    this.endpoint = {
      kind: 'light',
      emissionPoint: this.emissionPoint,
      emissionNormal: this.emissionNormal,
      emissionDirection: direction,
      pdfArea: this.pdfArea,
    };
  }

  vertexBegin(index: number): void {
    this.vertices.push({
      index,
      hit: null,
      event: null,
      throughputAfter: null,
      roulette: null,
    });
  }

  hit(hit: HitTranscript): void {
    this.vertices[this.vertices.length - 1] = { ...this.current, hit };
  }

  miss(): void {
    // The vertex keeps hit: null — the walk ended by escaping.
  }

  cameraConnection(connection: CameraConnectionRecord): void {
    this.connections.push(connection);
  }

  event(event: ScatterEvent): void {
    this.vertices[this.vertices.length - 1] = { ...this.current, event };
  }

  throughputAfter(throughput: Spectral4): void {
    this.vertices[this.vertices.length - 1] = { ...this.current, throughputAfter: throughput };
  }

  roulette(roulette: RouletteTranscript): void {
    this.vertices[this.vertices.length - 1] = { ...this.current, roulette };
  }

  terminal(kind: TerminalKind): void {
    this.terminalKind = kind;
  }

  end(): void {
    // The record is read via `record`; nothing to flush.
  }

  get record(): PathRecord {
    if (!this.identity || !this.lambdas || !this.endpoint) {
      throw new Error('light record read before the slot completed');
    }
    return {
      schema: PATH_SCHEMA_VERSION,
      identity: this.identity,
      lambdas: this.lambdas,
      pdfSum: this.pdfSum,
      endpoint: this.endpoint,
      vertices: this.vertices,
      connections: this.connections,
      terminal: this.terminalKind,
      radiance: [0, 0, 0, 0],
    };
  }
}
