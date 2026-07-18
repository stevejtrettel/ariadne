// The geometry module's mirror-test manifest (design/06). Tolerance twins
// with adversarial grids: grazing sphere hits (catastrophic cancellation in
// the discriminant — gated looser, with the observed maximum reported),
// near-edge triangle hits, from-inside hits, parallel rays, and the measured
// non-planar Cornell left wall.

import type { MirrorSuite } from '../probes/harness/parity';
import { pcg4d } from '../sampling';
import { intersect, quadArea, type Geometry, type GeometryHit } from './primitives';
import { add, normalize, scale, sub, vec3, type Vec3 } from './vec';

const T_MIN = 1e-3;

/** Deterministic unit floats from pcg4d — the manifests' only randomness. */
function hashFloats(count: number, salt: number): number[] {
  const out: number[] = [];
  for (let i = 0; out.length < count; i++) {
    const lanes = pcg4d(i, salt, 0x9e37, 0x79b9);
    for (const lane of lanes) out.push((lane >>> 8) / 2 ** 24);
  }
  return out.slice(0, count);
}

function packHit(expected: number[], hit: GeometryHit | null): void {
  if (hit === null) {
    expected.push(-1, 0, 0, 0, 0, 0, 0, 0);
  } else {
    expected.push(
      hit.t,
      hit.position.x,
      hit.position.y,
      hit.position.z,
      hit.normal.x,
      hit.normal.y,
      hit.normal.z,
      0,
    );
  }
}

const HIT_APPLY_SPHERE = `
fn apply(in_base: u32, out_base: u32) {
  let cr = parity_in[in_base];
  let ot = parity_in[in_base + 1u];
  let d = parity_in[in_base + 2u];
  let hit = intersect_sphere(cr.xyz, cr.w, ot.xyz, d.xyz, ot.w);
  parity_out[out_base] = vec4f(hit.t, hit.position);
  parity_out[out_base + 1u] = vec4f(hit.normal, 0.0);
}`;

const HIT_APPLY_QUAD = `
fn apply(in_base: u32, out_base: u32) {
  let v0 = parity_in[in_base];
  let v1 = parity_in[in_base + 1u];
  let v2 = parity_in[in_base + 2u];
  let v3 = parity_in[in_base + 3u];
  let o = parity_in[in_base + 4u];
  let d = parity_in[in_base + 5u];
  let hit = intersect_quad(v0.xyz, v1.xyz, v2.xyz, v3.xyz, o.xyz, d.xyz, v0.w);
  parity_out[out_base] = vec4f(hit.t, hit.position);
  parity_out[out_base + 1u] = vec4f(hit.normal, 0.0);
}`;

// The measured Cornell left wall (non-planar) and floor — vertices verbatim
// from data/cornell-box/geometry.json.
const LEFT_WALL: [Vec3, Vec3, Vec3, Vec3] = [
  vec3(552.8, 0, 0),
  vec3(549.6, 0, 559.2),
  vec3(556, 548.8, 559.2),
  vec3(556, 548.8, 0),
];
const FLOOR: [Vec3, Vec3, Vec3, Vec3] = [
  vec3(552.8, 0, 0),
  vec3(0, 0, 0),
  vec3(0, 0, 559.2),
  vec3(549.6, 0, 559.2),
];

export function geometryMirrorSuite(geometryWgsl: string): MirrorSuite {
  // --- spheres, standard: hashed spheres and rays aimed at (and near) them.
  const standardIn: number[] = [];
  const standardExp: number[] = [];
  const rs = hashFloats(6 * 600, 0x5fe1);
  for (let i = 0; i < 600; i++) {
    const center = vec3(
      rs[i * 6]! * 400 - 200,
      rs[i * 6 + 1]! * 400 - 200,
      rs[i * 6 + 2]! * 400 - 200,
    );
    const radius = 10 + rs[i * 6 + 3]! * 140;
    const origin = vec3(rs[i * 6 + 4]! * 800 - 400, rs[i * 6 + 5]! * 800 - 400, -600);
    // Aim at the center, at a point inside, and away (miss/behind).
    const targets = [center, add(center, vec3(radius * 0.5, 0, 0)), sub(origin, center)];
    for (const target of targets) {
      const direction = normalize(sub(target, origin));
      pushSphereCase(standardIn, standardExp, center, radius, origin, direction);
    }
  }
  // From inside: origin at the center.
  for (let i = 0; i < 50; i++) {
    const direction = hashedDirection(i, 0xd1a);
    pushSphereCase(standardIn, standardExp, vec3(0, 0, 0), 50, vec3(0, 0, 0), direction);
  }

  // --- spheres, grazing: impact parameter radius·(1±eps).
  const grazingIn: number[] = [];
  const grazingExp: number[] = [];
  for (const eps of [1e-2, 1e-3, 1e-4]) {
    for (let i = 0; i < 200; i++) {
      const radius = 20 + hashFloats(1, i + 1000)[0]! * 100;
      const center = vec3(0, 0, 0);
      const p = radius * (1 + (i % 2 === 0 ? -eps : eps)); // alternate hit/miss
      const origin = vec3(p, 0, -500);
      pushSphereCase(grazingIn, grazingExp, center, radius, origin, vec3(0, 0, 1));
    }
  }

  // --- quads: Cornell surfaces, rays from inside the box, including
  // near-edge and off-quad aims and the non-planar wall's seam.
  const quadIn: number[] = [];
  const quadExp: number[] = [];
  const qs = hashFloats(4 * 800, 0x9d0d);
  for (let i = 0; i < 800; i++) {
    const quad = i % 2 === 0 ? LEFT_WALL : FLOOR;
    const origin = vec3(
      50 + qs[i * 4]! * 450,
      20 + qs[i * 4 + 1]! * 500,
      30 + qs[i * 4 + 2]! * 500,
    );
    // Aim at a barycentric-ish point of the quad, including edge margins.
    const w = qs[i * 4 + 3]!;
    const margin = i % 5 === 0 ? 1e-4 : w * 0.98 + 0.01;
    const target = add(
      quad[0],
      add(scale(sub(quad[1], quad[0]), margin), scale(sub(quad[2], quad[1]), w * 0.9)),
    );
    const direction = normalize(sub(target, origin));
    quadIn.push(quad[0].x, quad[0].y, quad[0].z, T_MIN);
    for (const v of [quad[1], quad[2], quad[3]]) quadIn.push(v.x, v.y, v.z, 0);
    quadIn.push(origin.x, origin.y, origin.z, 0, direction.x, direction.y, direction.z, 0);
    const geometry: Geometry = { kind: 'quad', vertices: quad };
    packHit(quadExp, intersect(geometry, { origin, direction }, T_MIN));
  }

  // --- quad_area: the same two quads plus hashed irregular ones.
  const areaIn: number[] = [];
  const areaExp: number[] = [];
  const irregular = hashFloats(12 * 100, 0xa3ea);
  const areaQuads: [Vec3, Vec3, Vec3, Vec3][] = [LEFT_WALL, FLOOR];
  for (let i = 0; i < 100; i++) {
    const v = (j: number) =>
      vec3(
        irregular[i * 12 + j * 3]! * 500,
        irregular[i * 12 + j * 3 + 1]! * 500,
        irregular[i * 12 + j * 3 + 2]! * 500,
      );
    areaQuads.push([v(0), v(1), v(2), v(3)]);
  }
  for (const quad of areaQuads) {
    for (const vertex of quad) areaIn.push(vertex.x, vertex.y, vertex.z, 0);
    areaExp.push(quadArea({ kind: 'quad', vertices: quad }), 0, 0, 0);
  }

  return {
    id: 'PAR-geometry',
    library: [geometryWgsl],
    cases: [
      {
        // Measured 2026-07-17 (experiment 004): max rel 1.7e-3 — NOT noise.
        // The discriminant b²−c carries ~ulp(|origin−center|²) absolute error
        // against a value of ~radius², so error scales like
        // (distance/radius)²·ε_f32: small spheres far from the origin lose
        // real precision. This is the shadow-acne mechanism, quantified; it
        // feeds R0's scaled-epsilon decision. Gate = measured + margin.
        name: 'intersect_sphere (standard + inside + miss)',
        tier: 'relative',
        tolerance: 5e-3,
        inputStride: 3,
        outputStride: 2,
        wgslApply: HIT_APPLY_SPHERE,
        inputs: new Float32Array(standardIn),
        expected: new Float64Array(standardExp),
      },
      {
        // Grazing hits amplify the same cancellation further; measured max
        // 0.017 at ε=1e-4 impact-parameter margin (experiment 004). No
        // hit/miss flips — the grid stays outside f32 noise of the boundary;
        // deeper grazing (where hit/miss itself flips) is bridge part-2 work.
        name: 'intersect_sphere (grazing, adversarial)',
        tier: 'relative',
        tolerance: 0.05,
        inputStride: 3,
        outputStride: 2,
        wgslApply: HIT_APPLY_SPHERE,
        inputs: new Float32Array(grazingIn),
        expected: new Float64Array(grazingExp),
      },
      {
        name: 'intersect_quad (Cornell measured quads, near-edge aims)',
        tier: 'relative',
        tolerance: 1e-4,
        inputStride: 6,
        outputStride: 2,
        wgslApply: HIT_APPLY_QUAD,
        inputs: new Float32Array(quadIn),
        expected: new Float64Array(quadExp),
      },
      {
        name: 'quad_area',
        tier: 'relative',
        tolerance: 1e-5,
        inputStride: 4,
        wgslApply: `
fn apply(in_base: u32, out_base: u32) {
  parity_out[out_base] = vec4f(quad_area(parity_in[in_base].xyz, parity_in[in_base + 1u].xyz, parity_in[in_base + 2u].xyz, parity_in[in_base + 3u].xyz), 0.0, 0.0, 0.0);
}`,
        inputs: new Float32Array(areaIn),
        expected: new Float64Array(areaExp),
      },
    ],
  };
}

function pushSphereCase(
  inputs: number[],
  expected: number[],
  center: Vec3,
  radius: number,
  origin: Vec3,
  direction: Vec3,
): void {
  inputs.push(center.x, center.y, center.z, radius);
  inputs.push(origin.x, origin.y, origin.z, T_MIN);
  inputs.push(direction.x, direction.y, direction.z, 0);
  const geometry: Geometry = { kind: 'sphere', center, radius };
  packHit(expected, intersect(geometry, { origin, direction }, T_MIN));
}

function hashedDirection(i: number, salt: number): Vec3 {
  const [a, b] = pcg4d(i, salt, 0x1234, 0x5678);
  const z = ((a >>> 8) / 2 ** 24) * 2 - 1;
  const phi = ((b >>> 8) / 2 ** 24) * 2 * Math.PI;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return vec3(r * Math.cos(phi), r * Math.sin(phi), z);
}
