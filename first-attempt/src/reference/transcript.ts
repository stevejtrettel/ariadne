// The path transcript: the biography of one light path, every decision with
// its comparands, densities labeled with their measures. This is the path
// microscope's data model (docs/design/07): the CPU builds one through the
// PathObserver hooks in the integrator; the engine decodes one from the GPU
// trace buffer. The fork protocol (compare-transcripts.ts) sees only this
// type and never knows which machine produced which side.
//
// Faithfulness rule: a transcript records the values the tracer actually
// computed, in the order it computed them — never a re-derivation. Fields are
// null exactly when the tracer did not compute them (e.g. the NEE solid-angle
// pdf is not computed for an occluded connection), so "null" itself is
// information: it says which branch the path took.

import type { Ray } from '../geometry/primitives';
import type { Vec3 } from '../geometry/vec';
import type { SampleKey } from '../sampling';
import type { Spectral4 } from '../spectral';

export type Lambda4 = readonly [number, number, number, number];

/** One scene intersection, with the quad triangle bit (derived the same way
 * the GPU derives it: re-test the first triangle). */
export interface HitTranscript {
  readonly prim: number;
  readonly t: number;
  readonly position: Vec3;
  readonly normal: Vec3;
  readonly secondTriangle: boolean;
}

/** An emissive hit's contribution. `pdfLightSolidAngle` is the light
 * sampler's density for this direction, converted to solid angle at the
 * previous vertex via the propagator Jacobian — null when the previous event
 * was delta (MIS weight 1, no density computed). */
export interface EmissiveTranscript {
  readonly misWeight: number;
  readonly pdfLightSolidAngle: number | null;
  /** throughput · Le · weight, per lane, before the wavelength-pdf division. */
  readonly contribution: Spectral4;
}

/** One next-event-estimation attempt (recorded only when the material is
 * continuous — delta materials skip NEE on both sides of the bridge).
 * pdfArea is in area measure on the light; pdfSolidAngle is its conversion
 * at the shading point. Nulls mark the rejection point: cosLight ≤ 0 stops
 * before the visibility test (occluded null); occlusion stops before the
 * measure conversion. */
export interface NeeTranscript {
  readonly lightPoint: Vec3;
  readonly pdfArea: number;
  readonly cosLight: number;
  readonly occluded: boolean | null;
  readonly pdfSolidAngle: number | null;
  readonly misWeight: number | null;
  readonly contribution: Spectral4 | null;
}

/** The path-extension event. Continuous events carry their solid-angle
 * density; delta events are categorical (no fictional density) and carry the
 * decision comparands instead: which lobe, and — for the dielectric — the
 * lobe-selection sample against the Fresnel reflectance it was compared to. */
export type EventTranscript =
  | { readonly kind: 'continuous'; readonly wi: Vec3; readonly pdfSolidAngle: number }
  | {
      readonly kind: 'delta';
      readonly wi: Vec3;
      readonly lobe: 'mirror' | 'reflect' | 'transmit';
      readonly uLobe: number | null;
      readonly fresnelF: number | null;
    }
  | { readonly kind: 'absorbed' };

export interface RouletteTranscript {
  readonly q: number;
  readonly u: number;
  readonly survived: boolean;
}

export interface BounceTranscript {
  readonly bounce: number;
  /** null = the ray escaped (miss). */
  hit: HitTranscript | null;
  emissive: EmissiveTranscript | null;
  nee: NeeTranscript | null;
  /** null when never reached: after a miss, or on the wavefront engines'
   * final bounce (they stop before sampling an extension that could not be
   * traced — the CPU and R0 sample it anyway; the comparator knows). */
  event: EventTranscript | null;
  /** Throughput after the extension event, before roulette compensation. */
  throughputAfter: Spectral4 | null;
  roulette: RouletteTranscript | null;
}

export type TerminalKind = 'miss' | 'absorbed' | 'roulette' | 'maxDepth' | 'none';

export interface PathTranscript {
  readonly key: SampleKey;
  readonly lambdas: Lambda4;
  /** Σₖ p(λᵏ) — the wavelength-pdf sum the caller divides by (design/04). */
  readonly pdfSum: number;
  readonly cameraRay: Ray;
  readonly bounces: readonly BounceTranscript[];
  readonly terminal: TerminalKind;
  /** Per-lane radiance, all directional pdfs divided in, before the
   * wavelength-pdf division — tracePath's return value. */
  readonly radiance: Spectral4;
  /** The raw primary-sample-space consumption (axis → value, in order) from
   * the RecordingProvider — the other view of the same path. CPU side only. */
  readonly samples?: readonly { readonly axis: number; readonly value: number }[];
}

/** Observation hooks threaded through tracePath/renderSample. Every method is
 * optional and receives only values the tracer already computed — an absent
 * observer changes nothing, and the default-scene hash gate proves it. */
export interface PathObserver {
  sampleBegin?(key: SampleKey, cameraRay: Ray, lambdas: Lambda4, pdfSum: number): void;
  bounceBegin?(bounce: number): void;
  hit?(hit: HitTranscript): void;
  miss?(): void;
  emissive?(emissive: EmissiveTranscript): void;
  nee?(nee: NeeTranscript): void;
  event?(event: EventTranscript): void;
  throughputAfter?(throughput: Spectral4): void;
  roulette?(roulette: RouletteTranscript): void;
  terminal?(kind: TerminalKind): void;
  sampleEnd?(
    radiance: Spectral4,
    samples: readonly { readonly axis: number; readonly value: number }[],
  ): void;
}

/** Assembles a PathTranscript from the observer hooks. One builder per
 * sample; `transcript` is valid after sampleEnd has fired. */
export class TranscriptBuilder implements PathObserver {
  private key: SampleKey | null = null;
  private cameraRay: Ray | null = null;
  private lambdas: Lambda4 | null = null;
  private pdfSum = 0;
  private bounces: BounceTranscript[] = [];
  private terminalKind: TerminalKind = 'none';
  private radiance: Spectral4 | null = null;
  private samples: readonly { axis: number; value: number }[] = [];

  private get current(): BounceTranscript {
    const entry = this.bounces[this.bounces.length - 1];
    if (!entry) throw new Error('observer hook fired before bounceBegin');
    return entry;
  }

  sampleBegin(key: SampleKey, cameraRay: Ray, lambdas: Lambda4, pdfSum: number): void {
    this.key = key;
    this.cameraRay = cameraRay;
    this.lambdas = lambdas;
    this.pdfSum = pdfSum;
    this.bounces = [];
    this.terminalKind = 'none';
    this.radiance = null;
  }

  bounceBegin(bounce: number): void {
    this.bounces.push({
      bounce,
      hit: null,
      emissive: null,
      nee: null,
      event: null,
      throughputAfter: null,
      roulette: null,
    });
  }

  hit(hit: HitTranscript): void {
    this.current.hit = hit;
  }

  miss(): void {
    this.current.hit = null;
  }

  emissive(emissive: EmissiveTranscript): void {
    this.current.emissive = emissive;
  }

  nee(nee: NeeTranscript): void {
    this.current.nee = nee;
  }

  event(event: EventTranscript): void {
    this.current.event = event;
  }

  throughputAfter(throughput: Spectral4): void {
    this.current.throughputAfter = throughput;
  }

  roulette(roulette: RouletteTranscript): void {
    this.current.roulette = roulette;
  }

  terminal(kind: TerminalKind): void {
    this.terminalKind = kind;
  }

  sampleEnd(
    radiance: Spectral4,
    samples: readonly { readonly axis: number; readonly value: number }[],
  ): void {
    this.radiance = radiance;
    this.samples = samples;
  }

  get transcript(): PathTranscript {
    if (!this.key || !this.cameraRay || !this.lambdas || !this.radiance) {
      throw new Error('transcript read before the sample completed');
    }
    return {
      key: this.key,
      lambdas: this.lambdas,
      pdfSum: this.pdfSum,
      cameraRay: this.cameraRay,
      bounces: this.bounces,
      terminal: this.terminalKind,
      radiance: this.radiance,
      samples: this.samples,
    };
  }
}
