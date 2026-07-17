// Plain f64 3-vectors for the CPU reference. Deliberately naive: immutable
// objects and small pure functions, optimized for being obviously correct
// (the reference's job, per docs/design/00-plan-shape.md). The GPU side has
// its own vector types; nothing here is shared machinery.

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export function vec3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function length(a: Vec3): number {
  return Math.sqrt(dot(a, a));
}

export function normalize(a: Vec3): Vec3 {
  return scale(a, 1 / length(a));
}

export function negate(a: Vec3): Vec3 {
  return { x: -a.x, y: -a.y, z: -a.z };
}

/** Mirror reflection of w about unit normal n (w pointing away from surface). */
export function reflect(w: Vec3, n: Vec3): Vec3 {
  return sub(scale(n, 2 * dot(w, n)), w);
}

/** An orthonormal basis (t, b, n) around unit normal n (Duff et al. 2017, JCGT). */
export function orthonormalBasis(n: Vec3): { t: Vec3; b: Vec3 } {
  // Source: Duff, Burgess, Christensen, Hery, Kensler, Liani, Villemin,
  // "Building an Orthonormal Basis, Revisited", JCGT 2017.
  // https://jcgt.org/published/0006/01/01/
  const s = n.z >= 0 ? 1 : -1;
  const a = -1 / (s + n.z);
  const b = n.x * n.y * a;
  return {
    t: vec3(1 + s * n.x * n.x * a, s * b, -s * n.x),
    b: vec3(b, s + n.y * n.y * a, -n.y),
  };
}
