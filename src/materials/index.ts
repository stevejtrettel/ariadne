// Public surface of the materials module — chart-local scattering (doc 06).
// See README.md and docs/design/11-materials.md.

export type { BsdfAxes, BsdfSample, Material, TransportMode } from './material';
export { reflectLocal } from './material';
export { diffuse } from './diffuse';
export { mirror } from './mirror';
export { dielectric, fresnelDielectric } from './dielectric';
