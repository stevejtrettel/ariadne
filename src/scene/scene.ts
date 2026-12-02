// The Scene value: (T, E) + the space it inhabits, as compiled output
// (design/12). The world description is plain listed data — every binding an
// explicit statement, both directions of the shape↔carrier↔role coupling
// present in the value (declared once in the input, listed twice in the
// output, validated coherent; design/12 §2). Facts live in the value;
// machinery (the aggregate) is built from it and lives beside it (§4).

import { bvhAggregate } from '../geometry';
import type { Aggregate, Shape } from '../geometry';
import type { Material } from '../materials';
import type { Emitter } from '../endpoints';
import type { Propagator } from '../propagator';

export type PrimId = number; //    stable integer ids (doc 03 §3) — the future
export type MaterialId = number; // compiler's symbol table, present from day 1
export type EmitterId = number;

/** One thing in T: an intersectable shape wearing a material. */
export interface Primitive {
  readonly id: PrimId;
  readonly shape: Shape;
  readonly materialId: MaterialId;
}

/** One source in E: a role, plus the E → T direction of the binding, listed
 * (design/12 §2 — the input's one declaration, written into the value). */
export interface SceneEmitter {
  readonly id: EmitterId;
  readonly emitter: Emitter;
  /** "I sit on primitive k" — or nothing (a point light has no T-presence). */
  readonly carrier: PrimId | null;
}

/** The world, exactly: (T, E) + the space it inhabits (doc 03 §1/§2). */
export interface Scene {
  readonly propagator: Propagator; // doc 03 §2's coherence obligation, one writer
  readonly primitives: readonly Primitive[];
  readonly materials: readonly Material[]; // indexed by MaterialId
  readonly emitters: readonly SceneEmitter[];
  /** The T → E direction, listed (design/12 §2): emitterOf[primId] = the
   * emitter sitting on that primitive, or null. Redundant with the carrier
   * declarations BY DESIGN (compiled output lists both directions); the
   * validator holds the two coherent, and emissive-hit reads this directly. */
  readonly emitterOf: readonly (EmitterId | null)[];
}

/** What the constructor takes: the value minus the listings it emits itself.
 * Ids are explicit (compiled output writes its symbol table); the validator
 * checks them against position rather than stamping them silently. */
export interface SceneInput {
  readonly propagator: Propagator;
  readonly primitives: readonly Primitive[];
  readonly materials: readonly Material[];
  readonly emitters: readonly SceneEmitter[];
}

/** The scene with its intersection machinery (design/12 §4): every fact is in
 * `scene`, readable; the aggregate is built from it, in id order. */
export interface BuiltScene {
  readonly scene: Scene;
  readonly aggregate: Aggregate;
}

/**
 * The coherence validator (design/12 §8, the §2 third layer): checks a Scene
 * VALUE, wherever it came from — the constructor runs it, and any consumer of
 * a scene it did not construct (a future deserializer, a hand-edited value)
 * reruns it. A scene that fails is rejected loudly, never walked.
 */
export function validateScene(scene: Scene): void {
  const { primitives, materials, emitters, emitterOf } = scene;
  primitives.forEach((p, i) => {
    if (p.id !== i)
      throw new Error(`scene: primitives[${i}].id is ${p.id}, must equal its position`);
    if (p.materialId < 0 || p.materialId >= materials.length) {
      throw new Error(`scene: primitive ${i} names material ${p.materialId}, which does not exist`);
    }
  });
  emitters.forEach((e, i) => {
    if (e.id !== i) throw new Error(`scene: emitters[${i}].id is ${e.id}, must equal its position`);
    if (e.carrier !== null && (e.carrier < 0 || e.carrier >= primitives.length)) {
      throw new Error(`scene: emitter ${i} declares carrier ${e.carrier}, which does not exist`);
    }
  });
  // emitterOf must be PRECISELY the carrier declarations, inverted.
  if (emitterOf.length !== primitives.length) {
    throw new Error(
      `scene: emitterOf lists ${emitterOf.length} entries for ${primitives.length} primitives`,
    );
  }
  const inverted: (EmitterId | null)[] = primitives.map(() => null);
  for (const e of emitters) {
    if (e.carrier === null) continue;
    if (inverted[e.carrier] !== null) {
      throw new Error(`scene: primitive ${e.carrier} is declared the carrier of two emitters`);
    }
    inverted[e.carrier] = e.id;
  }
  emitterOf.forEach((entry, k) => {
    if (entry !== inverted[k]) {
      throw new Error(
        `scene: emitterOf[${k}] is ${entry}, but the carrier declarations say ${inverted[k]}`,
      );
    }
  });
}

/**
 * The one constructor (design/12 §2): takes the declarations, emits the value
 * with both directions of the binding listed, validates it, and builds the
 * aggregate in id order — which is exactly what makes the aggregate's stamped
 * `primId` equal the scene's id (§4, the identity requirement of doc 03 §3).
 */
export function buildScene(input: SceneInput): BuiltScene {
  const emitterOf: (EmitterId | null)[] = input.primitives.map(() => null);
  for (const e of input.emitters) {
    if (e.carrier !== null && e.carrier >= 0 && e.carrier < emitterOf.length) {
      emitterOf[e.carrier] = e.id; // duplicates surface in validateScene below
    }
  }
  const scene: Scene = {
    propagator: input.propagator,
    primitives: input.primitives,
    materials: input.materials,
    emitters: input.emitters,
    emitterOf,
  };
  validateScene(scene);
  return {
    scene,
    aggregate: bvhAggregate(scene.primitives.map((p) => p.shape)),
  };
}
