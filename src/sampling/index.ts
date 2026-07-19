// Public surface of the sampling module. See README.md in this folder and
// docs/design/01-sample-coordinates.md.

export {
  BASE_SIZE,
  BOUNCE_STRIDE,
  BaseSlot,
  BounceSlot,
  EndpointSlot,
  baseAxis,
  bounceAxis,
} from './dimensions';
export { pcg4d, u32ToUnitF32, type U32x4 } from './pcg4d';
export {
  HashProvider,
  OverlayProvider,
  RecordingProvider,
  type SampleKey,
  type SampleProvider,
} from './provider';
export { SampleStream } from './stream';
