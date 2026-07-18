// The propagator module's mirror-test manifest (design/06). Tolerance twins,
// including the deliberately nasty near-coincident connect — subtractive
// cancellation at scene scale is the first quantified instance of the f32
// robustness concerns the platform doc raised (docs/overview/02).

import type { MirrorSuite } from '../probes/harness/parity';
import { pcg4d } from '../sampling';
import { vec3, type Vec3 } from '../geometry/vec';
import { euclidean } from './euclidean';

function hashedPoint(i: number, salt: number, scale: number): Vec3 {
  const [a, b, c] = pcg4d(i, salt, 0xabcd, 0xef01);
  const u = (x: number) => ((x >>> 8) / 2 ** 24) * 2 - 1;
  return vec3(u(a) * scale, u(b) * scale, u(c) * scale);
}

const CONNECT_APPLY = `
fn apply(in_base: u32, out_base: u32) {
  let conn = propagator_connect(parity_in[in_base].xyz, parity_in[in_base + 1u].xyz);
  parity_out[out_base] = vec4f(f32(conn.valid), conn.direction);
  parity_out[out_base + 1u] = vec4f(conn.distance, conn.arrival_direction.x, 0.0, 0.0);
}`;

function pushConnect(inputs: number[], expected: number[], a: Vec3, b: Vec3): void {
  inputs.push(a.x, a.y, a.z, 0, b.x, b.y, b.z, 0);
  const [connection] = euclidean.connect(a, b);
  if (connection === undefined) {
    expected.push(0, 0, 0, 0, 0, 0, 0, 0);
  } else {
    expected.push(
      1,
      connection.direction.x,
      connection.direction.y,
      connection.direction.z,
      connection.distance,
      connection.arrivalDirection.x,
      0,
      0,
    );
  }
}

export function propagatorMirrorSuite(propagatorWgsl: string): MirrorSuite {
  const standardIn: number[] = [];
  const standardExp: number[] = [];
  for (let i = 0; i < 1500; i++) {
    pushConnect(standardIn, standardExp, hashedPoint(i, 0xc0, 600), hashedPoint(i, 0xc1, 600));
  }
  pushConnect(standardIn, standardExp, vec3(1, 2, 3), vec3(1, 2, 3)); // a === b → invalid

  // Near-coincident endpoints at scene scale: span 1e-3..1 across positions
  // of magnitude ~500 — subtractive cancellation territory.
  const nearIn: number[] = [];
  const nearExp: number[] = [];
  for (const span of [1, 1e-1, 1e-2, 1e-3]) {
    for (let i = 0; i < 100; i++) {
      const a = hashedPoint(i, 0xc2, 500);
      const offset = hashedPoint(i, 0xc3, 1);
      const norm = Math.hypot(offset.x, offset.y, offset.z) || 1;
      const b = vec3(
        a.x + (offset.x / norm) * span,
        a.y + (offset.y / norm) * span,
        a.z + (offset.z / norm) * span,
      );
      pushConnect(nearIn, nearExp, a, b);
    }
  }

  const jacobianIn: number[] = [];
  const jacobianExp: number[] = [];
  for (let i = 0; i < 500; i++) {
    const [a, b] = pcg4d(i, 0xc4, 0x1111, 0x2222);
    const distance = 1 + ((a >>> 8) / 2 ** 24) * 1500;
    const cosTheta = 0.01 + ((b >>> 8) / 2 ** 24) * 0.99;
    jacobianIn.push(distance, cosTheta, 0, 0);
    jacobianExp.push((distance * distance) / cosTheta, 0, 0, 0);
  }

  const offsetIn: number[] = [];
  const offsetExp: number[] = [];
  for (let i = 0; i < 500; i++) {
    const position = hashedPoint(i, 0xc5, 600);
    const normal = hashedPoint(i, 0xc6, 1);
    const norm = Math.hypot(normal.x, normal.y, normal.z) || 1;
    const n = vec3(normal.x / norm, normal.y / norm, normal.z / norm);
    offsetIn.push(position.x, position.y, position.z, 0, n.x, n.y, n.z, 0);
    const out = euclidean.offsetOrigin(position, n);
    offsetExp.push(out.x, out.y, out.z, 0);
  }

  return {
    id: 'PAR-propagator',
    library: [propagatorWgsl],
    cases: [
      {
        name: 'connect (standard spans)',
        tier: 'relative',
        tolerance: 1e-5,
        inputStride: 2,
        outputStride: 2,
        wgslApply: CONNECT_APPLY,
        inputs: new Float32Array(standardIn),
        expected: new Float64Array(standardExp),
      },
      {
        // Cancellation amplifies with position/span ratio (~5e5 at the worst
        // rung); the gate is loose on purpose and the observed maximum is the
        // datum — the first measured number for the platform doc's f32
        // robustness concerns (origin rebasing's eventual justification).
        name: 'connect (near-coincident, adversarial)',
        tier: 'relative',
        tolerance: 0.2,
        inputStride: 2,
        outputStride: 2,
        wgslApply: CONNECT_APPLY,
        inputs: new Float32Array(nearIn),
        expected: new Float64Array(nearExp),
      },
      {
        name: 'area_to_solid_angle jacobian',
        tier: 'relative',
        tolerance: 1e-5,
        wgslApply: `
fn apply(in_base: u32, out_base: u32) {
  let c = parity_in[in_base];
  parity_out[out_base] = vec4f(propagator_area_to_solid_angle(c.x, c.y), 0.0, 0.0, 0.0);
}`,
        inputs: new Float32Array(jacobianIn),
        expected: new Float64Array(jacobianExp),
      },
      {
        // The W-B offset is f32-specified (design/08): the CPU computes the
        // identical f32 quantity, so this is an ulp-tier contract like the
        // wavelength map — the integer-ulp path should be bit-exact; the
        // near-zero fallback path may contract to FMA (experiment 003's
        // mechanism), hence the small bound.
        name: 'offset_origin',
        tier: 'ulp',
        maxUlpBound: 2,
        inputStride: 2,
        wgslApply: `
fn apply(in_base: u32, out_base: u32) {
  parity_out[out_base] = vec4f(propagator_offset_origin(parity_in[in_base].xyz, parity_in[in_base + 1u].xyz), 0.0);
}`,
        inputs: new Float32Array(offsetIn),
        expected: new Float64Array(offsetExp),
      },
    ],
  };
}
