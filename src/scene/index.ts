// Public surface of the scene module — the world description, (T, E). See
// README.md and docs/design/12-scene.md.

export { buildScene, validateScene } from './scene';
export type {
  BuiltScene,
  EmitterId,
  MaterialId,
  PrimId,
  Primitive,
  Scene,
  SceneEmitter,
  SceneInput,
} from './scene';
export { ballOnPlane, cornellBox, LIGHT_DROP } from './cornell';
export type { CornellBox, CornellVariant } from './cornell';
