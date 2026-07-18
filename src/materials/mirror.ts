// The materials module's mirror-test manifest (design/06). Tolerance twins:
// the Duff basis (including near-pole normals — no singularity by
// construction, verified), cosine-weighted sampling at the u1 extremes,
// mirror reflection, and the power heuristic across pdf magnitudes.

import type { MirrorSuite } from '../probes/harness/parity';
import { pcg4d } from '../sampling';
import {
  add,
  dot,
  normalize,
  orthonormalBasis,
  reflect,
  scale,
  vec3,
  type Vec3,
} from '../geometry/vec';

function hashedUnit(i: number, salt: number): Vec3 {
  const [a, b] = pcg4d(i, salt, 0x1357, 0x2468);
  const z = ((a >>> 8) / 2 ** 24) * 2 - 1;
  const phi = ((b >>> 8) / 2 ** 24) * 2 * Math.PI;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return vec3(r * Math.cos(phi), r * Math.sin(phi), z);
}

/** The CPU truth for lambertian_sample_direction — the same arithmetic as
 * Lambertian.sample's direction construction (bsdf.ts), kept in lockstep. */
function cosineSampleDirection(normal: Vec3, u1: number, u2: number): Vec3 {
  const r = Math.sqrt(u1);
  const phi = 2 * Math.PI * u2;
  const { t, b } = orthonormalBasis(normal);
  return add(
    add(scale(t, r * Math.cos(phi)), scale(b, r * Math.sin(phi))),
    scale(normal, Math.sqrt(Math.max(0, 1 - u1))),
  );
}

export function materialsMirrorSuite(materialsWgsl: string): MirrorSuite {
  // --- basis: hashed directions + near-pole and axis-aligned normals.
  const normals: Vec3[] = [];
  for (let i = 0; i < 1000; i++) normals.push(hashedUnit(i, 0xba));
  for (const z of [1, -1]) normals.push(vec3(0, 0, z));
  for (const eps of [1e-4, 1e-6]) {
    normals.push(normalize(vec3(eps, 0, 1)), normalize(vec3(0, eps, -1)));
  }
  const basisIn: number[] = [];
  const basisExp: number[] = [];
  for (const n of normals) {
    basisIn.push(n.x, n.y, n.z, 0);
    const { t, b } = orthonormalBasis(n);
    basisExp.push(t.x, t.y, t.z, 0, b.x, b.y, b.z, 0);
  }

  // --- cosine sampling: normals × (u1, u2) including the extremes.
  const sampleIn: number[] = [];
  const sampleExp: number[] = [];
  const us = [0, 1e-6, 0.25, 0.5, 0.999999, (2 ** 24 - 1) / 2 ** 24];
  for (let i = 0; i < 300; i++) {
    const n = hashedUnit(i, 0xbb);
    const [a, b] = pcg4d(i, 0xbc, 0x9999, 0x8888);
    const u1s = [...us, (a >>> 8) / 2 ** 24];
    const u2 = (b >>> 8) / 2 ** 24;
    for (const u1 of u1s) {
      sampleIn.push(n.x, n.y, n.z, 0, u1, u2, 0, 0);
      const d = cosineSampleDirection(n, u1, u2);
      sampleExp.push(d.x, d.y, d.z, 0);
    }
  }

  // --- mirror reflection: wo on the normal side.
  const reflectIn: number[] = [];
  const reflectExp: number[] = [];
  for (let i = 0; i < 500; i++) {
    const n = hashedUnit(i, 0xbd);
    let w = hashedUnit(i, 0xbe);
    if (dot(w, n) < 0) w = scale(w, -1);
    reflectIn.push(w.x, w.y, w.z, 0, n.x, n.y, n.z, 0);
    const r = reflect(w, n);
    reflectExp.push(r.x, r.y, r.z, 0);
  }

  // --- power heuristic across magnitudes (solid-angle pdfs span decades).
  const misIn: number[] = [];
  const misExp: number[] = [];
  for (let i = 0; i < 500; i++) {
    const [a, b] = pcg4d(i, 0xbf, 0x7777, 0x6666);
    const pdfA = Math.pow(10, ((a >>> 8) / 2 ** 24) * 8 - 4);
    const pdfB = Math.pow(10, ((b >>> 8) / 2 ** 24) * 8 - 4);
    misIn.push(pdfA, pdfB, 0, 0);
    misExp.push((pdfA * pdfA) / (pdfA * pdfA + pdfB * pdfB), 0, 0, 0);
  }

  return {
    id: 'PAR-materials',
    library: [materialsWgsl],
    cases: [
      {
        name: 'orthonormal_basis (Duff, incl. poles)',
        tier: 'relative',
        tolerance: 1e-5,
        outputStride: 2,
        wgslApply: `
fn apply(in_base: u32, out_base: u32) {
  let basis = orthonormal_basis(parity_in[in_base].xyz);
  parity_out[out_base] = vec4f(basis.t, 0.0);
  parity_out[out_base + 1u] = vec4f(basis.b, 0.0);
}`,
        inputs: new Float32Array(basisIn),
        expected: new Float64Array(basisExp),
      },
      {
        name: 'lambertian_sample_direction (u1 extremes included)',
        tier: 'relative',
        tolerance: 1e-5,
        inputStride: 2,
        wgslApply: `
fn apply(in_base: u32, out_base: u32) {
  let n = parity_in[in_base].xyz;
  let u = parity_in[in_base + 1u];
  parity_out[out_base] = vec4f(lambertian_sample_direction(n, u.x, u.y), 0.0);
}`,
        inputs: new Float32Array(sampleIn),
        expected: new Float64Array(sampleExp),
      },
      {
        name: 'reflect_about',
        tier: 'relative',
        tolerance: 1e-5,
        inputStride: 2,
        wgslApply: `
fn apply(in_base: u32, out_base: u32) {
  parity_out[out_base] = vec4f(reflect_about(parity_in[in_base].xyz, parity_in[in_base + 1u].xyz), 0.0);
}`,
        inputs: new Float32Array(reflectIn),
        expected: new Float64Array(reflectExp),
      },
      {
        name: 'power_heuristic (pdf magnitudes 1e-4..1e4)',
        tier: 'relative',
        tolerance: 1e-6,
        wgslApply: `
fn apply(in_base: u32, out_base: u32) {
  let c = parity_in[in_base];
  parity_out[out_base] = vec4f(power_heuristic(c.x, c.y), 0.0, 0.0, 0.0);
}`,
        inputs: new Float32Array(misIn),
        expected: new Float64Array(misExp),
      },
    ],
  };
}
