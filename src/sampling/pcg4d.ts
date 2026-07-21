// pcg4d: a 4-in/4-out hash with full avalanche between all lanes.
// Adapted from Jarzynski & Olano, "Hash Functions for GPU Rendering",
// JCGT 9(3), 2020, https://jcgt.org/published/0009/03/02/ (listing for pcg4d).
// All arithmetic is exact u32 (Math.imul + >>> 0) so a WGSL mirror using native
// u32 ops produces bit-identical results.
//
// Quarried verbatim from first-attempt/src/sampling/pcg4d.ts (verified by the first attempt
// suite and experiment 003). Seed compatibility with the first attempt is a BINDING
// constraint of the rewrite (docs/architecture/04-rewrite-plan.md §6): this
// arithmetic is what makes every first attempt gate a per-path comparison. Any change
// here breaks the microscope against the first attempt and must not happen.

export type U32x4 = [number, number, number, number];

export function pcg4d(a: number, b: number, c: number, d: number): U32x4 {
  let x = (Math.imul(a, 1664525) + 1013904223) >>> 0;
  let y = (Math.imul(b, 1664525) + 1013904223) >>> 0;
  let z = (Math.imul(c, 1664525) + 1013904223) >>> 0;
  let w = (Math.imul(d, 1664525) + 1013904223) >>> 0;

  x = (x + Math.imul(y, w)) >>> 0;
  y = (y + Math.imul(z, x)) >>> 0;
  z = (z + Math.imul(x, y)) >>> 0;
  w = (w + Math.imul(y, z)) >>> 0;

  x ^= x >>> 16;
  y ^= y >>> 16;
  z ^= z >>> 16;
  w ^= w >>> 16;

  x = (x + Math.imul(y, w)) >>> 0;
  y = (y + Math.imul(z, x)) >>> 0;
  z = (z + Math.imul(x, y)) >>> 0;
  w = (w + Math.imul(y, z)) >>> 0;

  return [x, y, z, w];
}

/**
 * Map a u32 to [0,1) using only its top 24 bits. Every result is exactly
 * representable in f32, so CPU (f64) and GPU (f32) see bit-identical values —
 * stochastic decisions can never diverge across sides on the random value
 * itself. 24 bits is the effective resolution of f32 sampling regardless.
 */
export function u32ToUnitF32(u: number): number {
  return (u >>> 8) * 2 ** -24;
}
