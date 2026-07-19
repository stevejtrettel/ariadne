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
  transcribeLightSlot,
  findSplattingSlots,
} from './render';
export type { RenderOptions, LightRenderOptions, SplatHit } from './render';
export { PATH_SCHEMA_VERSION, fromCameraTranscript, geometryView } from './path-data';
export type {
  PathRecord,
  PathIdentity,
  PathFamily,
  VertexRecord,
  ConnectionRecord,
  CameraConnectionRecord,
  NeeConnectionRecord,
  EmissiveConnectionRecord,
  EndpointHeader,
  ScatterEvent,
  GeometryView,
  GeometrySegment,
} from './path-data';
export { LightTranscriptBuilder } from './light-transcript';
export type { LightPathObserver, LightObservation } from './light-transcript';
export { buildCornellBox, buildBallOnPlane } from './scene';
export type { Scene, Primitive, CornellData } from './scene';
export { TranscriptBuilder } from './transcript';
export { compareTranscripts, ulpDiff32 } from './compare-transcripts';
export type { Fork, ForkKind, ForkReport, FieldDiff, CompareOptions } from './compare-transcripts';
export { compareLightRecords } from './compare-light-records';
export type {
  LightForkReport,
  ConnectionAnomaly,
  ConnectionAnomalyKind,
  LightCompareOptions,
} from './compare-light-records';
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
