// Public surface of the geometry module — the loci where events happen (doc 06).
// See README.md and docs/architecture/02-component-architecture.md §5.

export { ANALYTIC_POSITION_ERROR, bvhAggregate, linearAggregate } from './geometry';
export type { Aggregate, Hit, LocalDir, Shape, SurfacePoint } from './geometry';
export { frameFromNormal } from './frame';
export type { Frame } from './frame';
export { sphere } from './shapes/sphere';
export { quad } from './shapes/quad';
