// Public surface of the propagator module — the STAGE (doc 06 §2). See
// README.md and docs/architecture/02-component-architecture.md §4.

export { areaToSolidAngle } from './propagator';
export type {
  Connection,
  ErrorBound,
  Point,
  Propagator,
  Segment,
  Tangent,
  Vec3,
} from './propagator';
export { euclidean } from './spaces/euclidean';
