// Public surface of the acceleration substrate — spatial indices, cross-cutting
// and answer-preserving (doc 06). See README.md and docs/design/10-acceleration.md.

export type { AABB } from './aabb';
export { EMPTY_AABB, fromPoints, union, unionPoint, centroid, surfaceArea, slabHit } from './aabb';
export type { BVH, BvhHit, Primitive, Timed } from './bvh/bvh';
export { buildBVH } from './bvh/bvh';
