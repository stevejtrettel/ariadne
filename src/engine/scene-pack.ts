// The scene pack: flattening the reference Scene into the buffers the
// kernels read. Pure representation (the engine role): the mathematics lives
// in the domain modules; this file only decides bytes.
//
// Layout contracts (mirrored by r0-megakernel.wgsl):
//
//   primitives: array<vec4f>, PRIM_STRIDE = 6 vec4s per primitive:
//     [0] = (kind, materialKind, albedoOffset, albedoCount)
//     [1] = (emissionOffset, emissionCount, eta, 0)  emissionCount = 0 → none;
//           eta is the dielectric's η (0 otherwise)
//     [2..5] = geometry: sphere → [2] = (center, radius);
//              quad → [2..5] = (v0..v3, one vertex per vec4, w unused)
//     Small integers ride as f32 — exact below 2²⁴ (the same argument as the
//     sampling system's 24-bit convention).
//
//   spectrum_data: the spectral.wgsl contract — per table at (offset, count):
//     wavelengths at [offset, offset+count), values at [offset+count, offset+2·count).
//     A ConstantSpectrum packs as a 2-point table over the full domain.
//
//   cie_data: 471 × (x̄, ȳ, z̄) interleaved, 1 nm from 360 (spectral.wgsl).

import type { QuadGeometry, SphereGeometry } from '../geometry/primitives';
import { Dielectric, Lambertian, Mirror } from '../materials/bsdf';
import type { Primitive, Scene } from '../reference/scene';
import type { CieObserver, Spectrum } from '../spectral';
import { ConstantSpectrum, LAMBDA_MAX, LAMBDA_MIN, TabulatedSpectrum } from '../spectral';

export const PRIM_STRIDE = 6; // vec4s per primitive
export const PRIM_KIND_SPHERE = 0;
export const PRIM_KIND_QUAD = 1;
export const MATERIAL_LAMBERTIAN = 0;
export const MATERIAL_MIRROR = 1;
export const MATERIAL_DIELECTRIC = 2;

export interface PackedScene {
  readonly primitives: Float32Array;
  readonly primitiveCount: number;
  readonly lightIndex: number;
  readonly spectrumData: Float32Array;
  readonly cieData: Float32Array;
}

/** Pack one spectrum into the shared table buffer, deduplicating by object
 * identity (the Cornell scenes reuse spectra across primitives). */
class SpectrumPacker {
  readonly data: number[] = [];
  private readonly seen = new Map<Spectrum, { offset: number; count: number }>();

  pack(spectrum: Spectrum): { offset: number; count: number } {
    const cached = this.seen.get(spectrum);
    if (cached) return cached;
    let wavelengths: readonly number[];
    let values: readonly number[];
    if (spectrum instanceof TabulatedSpectrum) {
      wavelengths = spectrum.wavelengths;
      values = spectrum.values;
    } else if (spectrum instanceof ConstantSpectrum) {
      wavelengths = [LAMBDA_MIN, LAMBDA_MAX];
      values = [spectrum.value, spectrum.value];
    } else {
      throw new Error('scene pack: unsupported spectrum representation');
    }
    const descriptor = { offset: this.data.length, count: wavelengths.length };
    this.data.push(...wavelengths, ...values);
    this.seen.set(spectrum, descriptor);
    return descriptor;
  }
}

export function packScene(scene: Scene, observer: CieObserver): PackedScene {
  const spectra = new SpectrumPacker();
  const primitives = new Float32Array(scene.primitives.length * PRIM_STRIDE * 4);

  scene.primitives.forEach((primitive: Primitive, index: number) => {
    const base = index * PRIM_STRIDE * 4;
    let materialKind: number;
    let albedo: { offset: number; count: number };
    let eta = 0;
    if (primitive.material instanceof Lambertian) {
      materialKind = MATERIAL_LAMBERTIAN;
      albedo = spectra.pack(primitive.material.albedo);
    } else if (primitive.material instanceof Mirror) {
      materialKind = MATERIAL_MIRROR;
      albedo = spectra.pack(primitive.material.reflectance);
    } else if (primitive.material instanceof Dielectric) {
      materialKind = MATERIAL_DIELECTRIC;
      albedo = spectra.pack(primitive.material.tint);
      eta = primitive.material.eta;
    } else {
      throw new Error('scene pack: unsupported material');
    }
    const emission = primitive.emission
      ? spectra.pack(primitive.emission)
      : { offset: 0, count: 0 };

    const geometry = primitive.geometry;
    primitives[base] = geometry.kind === 'sphere' ? PRIM_KIND_SPHERE : PRIM_KIND_QUAD;
    primitives[base + 1] = materialKind;
    primitives[base + 2] = albedo.offset;
    primitives[base + 3] = albedo.count;
    primitives[base + 4] = emission.offset;
    primitives[base + 5] = emission.count;
    primitives[base + 6] = eta; // dielectric only; 0 otherwise
    if (geometry.kind === 'sphere') {
      const sphere = geometry as SphereGeometry;
      primitives[base + 8] = sphere.center.x;
      primitives[base + 9] = sphere.center.y;
      primitives[base + 10] = sphere.center.z;
      primitives[base + 11] = sphere.radius;
    } else {
      const quad = geometry as QuadGeometry;
      quad.vertices.forEach((vertex, v) => {
        primitives[base + 8 + v * 4] = vertex.x;
        primitives[base + 9 + v * 4] = vertex.y;
        primitives[base + 10 + v * 4] = vertex.z;
      });
    }
  });

  const cieData = new Float32Array(471 * 3);
  for (let i = 0; i < 471; i++) {
    const [x, y, z] = observer.at(360 + i);
    cieData[i * 3] = x;
    cieData[i * 3 + 1] = y;
    cieData[i * 3 + 2] = z;
  }

  return {
    primitives,
    primitiveCount: scene.primitives.length,
    lightIndex: scene.lightIndex,
    spectrumData: new Float32Array(spectra.data),
    cieData,
  };
}
