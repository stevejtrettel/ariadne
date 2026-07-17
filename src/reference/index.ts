// Public surface of the CPU reference. See README.md in this folder.

export { PinholeCamera } from './camera';
export { Film } from './film';
export { tracePath, intersectScene } from './integrator';
export { renderScene, renderSample } from './render';
export type { RenderOptions } from './render';
export { buildCornellBox, buildBallOnPlane } from './scene';
export type { Scene, Primitive, PinholeCameraSpec, CornellData } from './scene';
export { Lambertian, Mirror } from './materials';
export type { Material, BsdfSample, BsdfEvaluation } from './materials';
export { intersect, quadArea, ORIGIN_EPSILON } from './geometry';
export type { Ray, Geometry, GeometryHit, SphereGeometry, QuadGeometry } from './geometry';
export * from './vec';
