// SampleStream: the consumer-facing API. Integrator, material, and light code
// request decisions by name; the stream translates names to axes (via the
// addressing scheme) and reads them from a provider. Call sites never do axis
// arithmetic, so the addressing can only be right or wrong in one place.
//
// Quarried from first-attempt/src/sampling/stream.ts (docs/architecture/
// 04-rewrite-plan.md §5): the name→axis translation is the addressing
// contract of design/01 and part of the first-attempt-parity seed compatibility.

import { BaseSlot, BounceSlot, EndpointSlot, baseAxis, bounceAxis } from './dimensions';
import type { SampleProvider } from './provider';

export class SampleStream {
  constructor(private readonly provider: SampleProvider) {}

  // Per-sample decisions.

  film(): [number, number] {
    return [
      this.provider.value(baseAxis(BaseSlot.FilmX)),
      this.provider.value(baseAxis(BaseSlot.FilmY)),
    ];
  }

  wavelength(): number {
    return this.provider.value(baseAxis(BaseSlot.Wavelength));
  }

  lens(): [number, number] {
    return [
      this.provider.value(baseAxis(BaseSlot.LensU)),
      this.provider.value(baseAxis(BaseSlot.LensV)),
    ];
  }

  time(): number {
    return this.provider.value(baseAxis(BaseSlot.Time));
  }

  // The endpoint-block reading for light paths (design/09, decision 1): the
  // same axes film() and lens() read, under their emission aliases.

  emissionPosition(): [number, number] {
    return [
      this.provider.value(baseAxis(EndpointSlot.EmissionPosU)),
      this.provider.value(baseAxis(EndpointSlot.EmissionPosV)),
    ];
  }

  emissionDirection(): [number, number] {
    return [
      this.provider.value(baseAxis(EndpointSlot.EmissionDirU)),
      this.provider.value(baseAxis(EndpointSlot.EmissionDirV)),
    ];
  }

  // Per-bounce decisions (bounces numbered from 0).

  bsdfLobe(bounce: number): number {
    return this.provider.value(bounceAxis(bounce, BounceSlot.BsdfLobe));
  }

  bsdfDirection(bounce: number): [number, number] {
    return [
      this.provider.value(bounceAxis(bounce, BounceSlot.BsdfU)),
      this.provider.value(bounceAxis(bounce, BounceSlot.BsdfV)),
    ];
  }

  lightSelect(bounce: number): number {
    return this.provider.value(bounceAxis(bounce, BounceSlot.LightSelect));
  }

  lightPoint(bounce: number): [number, number] {
    return [
      this.provider.value(bounceAxis(bounce, BounceSlot.LightU)),
      this.provider.value(bounceAxis(bounce, BounceSlot.LightV)),
    ];
  }

  roulette(bounce: number): number {
    return this.provider.value(bounceAxis(bounce, BounceSlot.Roulette));
  }

  // Per-segment (media) decisions — addressed now, consumed when media land.
  // Named seam (doc 02 §15): media's null-collision walks additionally need
  // indexed decision families (an unbounded per-segment count); these
  // once-per-bounce slots are not that mechanism.

  mediumDistance(bounce: number): number {
    return this.provider.value(bounceAxis(bounce, BounceSlot.MediumDistance));
  }

  mediumChannel(bounce: number): number {
    return this.provider.value(bounceAxis(bounce, BounceSlot.MediumChannel));
  }

  mediumPhase(bounce: number): [number, number] {
    return [
      this.provider.value(bounceAxis(bounce, BounceSlot.MediumPhaseU)),
      this.provider.value(bounceAxis(bounce, BounceSlot.MediumPhaseV)),
    ];
  }
}
