// The surface frame at a hit — the ONE place ambient and local coordinates
// cross (doc 02 §5). z is the normal; materials work in local coordinates and
// never see the space. Built once per vertex.

import type { Point, Tangent, Vec3 } from '../propagator';
import type { LocalDir } from './geometry';
import { add, cross, dot, normalize, scale } from './vec';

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

function frameFromAxes(origin: Point, x: Vec3, y: Vec3, z: Vec3): Frame {
  return {
    toLocal(t: Tangent): LocalDir {
      return { x: dot(t.dir, x), y: dot(t.dir, y), z: dot(t.dir, z) };
    },
    toAmbient(d: LocalDir): Tangent {
      const dir = add(add(scale(x, d.x), scale(y, d.y)), scale(z, d.z));
      return { base: origin, dir };
    },
  };
}

/** Build the surface frame at `origin` with unit outward `normal` (its z axis). */
export function frameFromNormal(origin: Point, normal: Vec3): Frame {
  const { tangent, bitangent } = basis(normal);
  return frameFromAxes(origin, tangent, bitangent, normal);
}

/**
 * An ORIENTED frame: z along `forward`, y toward `up` (Gram–Schmidt), x their
 * right-handed cross. A surface frame's in-plane axes are arbitrary
 * (frameFromNormal picks them for robustness); a sensor's are not — image
 * orientation is authored, so the caller states which way is up. `up` must not
 * be parallel to `forward`.
 */
export function frameFromForwardUp(origin: Point, forward: Vec3, up: Vec3): Frame {
  const z = normalize(forward);
  const x = normalize(cross(up, z));
  const y = cross(z, x); // unit: z ⟂ x, both unit
  return frameFromAxes(origin, x, y, z);
}
