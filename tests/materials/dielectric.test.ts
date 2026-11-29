// The dielectric's mathematics against known optics: normal-incidence
// Fresnel, Brewster-adjacent behavior, total internal reflection, Snell's law
// on the refracted direction, and the sampling contract (delta lobes, the
// η² radiance factor, lobe selection against F).
import { describe, expect, it } from 'vitest';
import { dot, length, normalize, vec3 } from '../../src/geometry';
import {
  Dielectric,
  fresnelDielectric,
  refractDirection,
  bsdfSampleWeight,
} from '../../src/materials';
import { ConstantSpectrum, pathWavelengths } from '../../src/spectral';

const ETA = 1.5;

describe('materials/dielectric', () => {
  it('matches known Fresnel values', () => {
    // Normal incidence: F = ((η−1)/(η+1))² = 0.04 for glass.
    expect(fresnelDielectric(1, ETA)).toBeCloseTo(0.04, 10);
    // Grazing incidence → 1.
    expect(fresnelDielectric(1e-4, ETA)).toBeGreaterThan(0.99);
    // Monotone in angle (for this η no Brewster dip in unpolarized average
    // below normal-incidence value).
    expect(fresnelDielectric(0.5, ETA)).toBeGreaterThan(fresnelDielectric(0.9, ETA));
  });

  it('returns 1 under total internal reflection', () => {
    // From inside glass (etaRel = 1/1.5), critical angle cos ≈ 0.745.
    const critical = Math.sqrt(1 - 1 / (ETA * ETA));
    expect(fresnelDielectric(critical - 0.01, 1 / ETA)).toBe(1);
    expect(fresnelDielectric(critical + 0.01, 1 / ETA)).toBeLessThan(1);
  });

  it('refracts per Snell and preserves unit length', () => {
    const n = vec3(0, 1, 0);
    const wo = normalize(vec3(0.6, 0.8, 0)); // away from surface
    const cosI = dot(wo, n);
    const wi = refractDirection(wo, n, cosI, ETA);
    expect(length(wi)).toBeCloseTo(1, 6);
    // Snell: sinθt = sinθi / η (transverse component flips side).
    const sinI = Math.sqrt(1 - cosI * cosI);
    const sinT = Math.hypot(wi.x, wi.z);
    expect(sinT).toBeCloseTo(sinI / ETA, 10);
    expect(wi.x).toBeLessThan(0); // opposite transverse side from wo
    expect(wi.y).toBeLessThan(0); // into the surface
  });

  it('samples delta lobes with the η² radiance factor', () => {
    const glass = new Dielectric(ETA, new ConstantSpectrum(1));
    const lambdas = pathWavelengths(0.5);
    const n = vec3(0, 1, 0);
    const wo = normalize(vec3(0.3, 0.95, 0));
    const F = fresnelDielectric(dot(wo, n), ETA);
    // uLobe below F: reflection, weight 1.
    const reflectSample = glass.sample({ wo, normal: n, lambdas, transport: 'radiance' }, F * 0.5)!;
    expect(reflectSample.kind).toBe('delta');
    if (reflectSample.kind === 'delta') {
      expect(bsdfSampleWeight(reflectSample)[0]).toBeCloseTo(1, 12);
      expect(reflectSample.direction.y).toBeGreaterThan(0);
    }
    // uLobe above F: transmission, weight 1/η².
    const transmitSample = glass.sample(
      { wo, normal: n, lambdas, transport: 'radiance' },
      F + (1 - F) * 0.5,
    )!;
    if (transmitSample.kind === 'delta') {
      expect(bsdfSampleWeight(transmitSample)[0]).toBeCloseTo(1 / (ETA * ETA), 12);
      expect(transmitSample.direction.y).toBeLessThan(0);
    }
    // From inside, past critical angle: F = 1, always reflects.
    const woInside = normalize(vec3(0.8, -0.6, 0)); // arriving from below
    const tir = glass.sample({ wo: woInside, normal: n, lambdas, transport: 'radiance' }, 0.999)!;
    if (tir.kind === 'delta') {
      expect(tir.direction.y).toBeLessThan(0); // stays inside
      expect(bsdfSampleWeight(tir)[0]).toBeCloseTo(1, 12);
    }
    // evaluate() is null: both lobes are delta, NEE must skip.
    expect(glass.evaluate()).toBeNull();
  });
});
