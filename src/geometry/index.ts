// Public surface of the geometry module — the loci where events happen (doc 06).
// See README.md and docs/architecture/02-component-architecture.md §5.

export { ANALYTIC_POSITION_ERROR, bvhAggregate, linearAggregate } from './geometry';
export type { Aggregate, CarrierPoint, Hit, LocalDir, Shape, SurfacePoint } from './geometry';
export { frameFromForwardUp, frameFromNormal } from './frame';
export type { Frame } from './frame';
export { cosineHemisphere, directionsThroughFrame, uniformSphereAt } from './directions';
export { sphere } from './shapes/sphere';
export { quad, quadPositions } from './shapes/quad';
export { pointPositions } from './shapes/point';
