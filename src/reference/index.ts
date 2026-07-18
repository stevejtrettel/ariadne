// Public surface of the CPU reference — the naive consumer only. The
// mathematics it consumes lives in the domain modules (src/geometry,
// src/materials, src/endpoints, src/propagator, src/spectral, src/sampling);
// import those directly for math. See README.md in this folder.

export { Film } from './film';
export { tracePath, intersectScene } from './integrator';
export { traceLightPath } from './light-tracer';
export type { LightSplat } from './light-tracer';
export {
  renderScene,
  renderSample,
  transcribeSample,
  renderLightScene,
  renderLightSlot,
} from './render';
export type { RenderOptions, LightRenderOptions } from './render';
export { buildCornellBox, buildBallOnPlane } from './scene';
export type { Scene, Primitive, CornellData } from './scene';
export { TranscriptBuilder } from './transcript';
export { compareTranscripts, ulpDiff32 } from './compare-transcripts';
export type { Fork, ForkKind, ForkReport, FieldDiff, CompareOptions } from './compare-transcripts';
export type {
  PathTranscript,
  PathObserver,
  BounceTranscript,
  HitTranscript,
  EmissiveTranscript,
  NeeTranscript,
  EventTranscript,
  RouletteTranscript,
  TerminalKind,
  Lambda4,
} from './transcript';
