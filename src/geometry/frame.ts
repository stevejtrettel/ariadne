// The surface frame at a hit — the ONE place ambient and local coordinates
// cross (doc 02 §5). z is the normal; materials work in local coordinates and
// never see the space. Built once per vertex.

import type { Point, Tangent, Vec3 } from '../propagator';
import type { LocalDir } from './geometry';
import { add, dot, scale } from './vec';

export interface Frame {
  /** Ambient based direction → local (z along the normal). */
  toLocal(t: Tangent): LocalDir;
  /** Local direction → ambient based direction at the hit. */
  toAmbient(d: LocalDir): Tangent;
}

/**
 * A robust orthonormal basis around a unit normal (Duff, Burgess, Christensen,
 * Hery, Kensler, Liani, Villemin, "Building an Orthonormal Basis, Revisited",
 * JCGT 2017 — re-derived). The branch-free sign trick avoids the degeneracy at
 * n.z = −1. Returns the two tangent axes; the third axis is n itself.
 */
function basis(n: Vec3): { tangent: Vec3; bitangent: Vec3 } {
  const s = n.z >= 0 ? 1 : -1;
  const a = -1 / (s + n.z);
  const b = n.x * n.y * a;
  return {
    tangent: { x: 1 + s * n.x * n.x * a, y: s * b, z: -s * n.x },
    bitangent: { x: b, y: s + n.y * n.y * a, z: -n.y },
  };
}

/** Build the surface frame at `origin` with unit outward `normal` (its z axis). */
export function frameFromNormal(origin: Point, normal: Vec3): Frame {
  const { tangent, bitangent } = basis(normal);
  return {
    toLocal(t: Tangent): LocalDir {
      return { x: dot(t.dir, tangent), y: dot(t.dir, bitangent), z: dot(t.dir, normal) };
    },
    toAmbient(d: LocalDir): Tangent {
      const dir = add(add(scale(tangent, d.x), scale(bitangent, d.y)), scale(normal, d.z));
      return { base: origin, dir };
    },
  };
}
