// Public surface of the CPU reference — the naive consumer only. The
// mathematics it consumes lives in the domain modules (src/geometry,
// src/materials, src/endpoints, src/propagator, src/spectral, src/sampling);
// import those directly for math. See README.md in this folder.

export { Film } from './film';
export { tracePath, intersectScene } from './integrator';
export { renderScene, renderSample } from './render';
export type { RenderOptions } from './render';
export { buildCornellBox, buildBallOnPlane } from './scene';
export type { Scene, Primitive, CornellData } from './scene';
