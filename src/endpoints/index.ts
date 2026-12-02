// Public surface of the endpoints module — the symmetric sampling pair. See
// README.md and docs/architecture/02-component-architecture.md §7.

export type { Emitter } from './emitters/emitter';
export { areaLight } from './emitters/area';
export { pointLight } from './emitters/point';
export type { FilmPoint, Sensor, SensorConnection, SensorSample } from './sensors/sensor';
export { pinhole } from './sensors/pinhole';
export type { PinholePose } from './sensors/pinhole';
