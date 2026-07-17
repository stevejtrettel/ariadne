// Intersection correctness on known configurations: spheres (outside, inside,
// miss, tMin), quads (hit, edge behavior, the measured non-planar Cornell
// left wall), and area computation.
import { describe, expect, it } from 'vitest';
import { intersect, quadArea, vec3, type QuadGeometry } from '../../src/reference';

const unitZ = vec3(0, 0, 1);

describe('reference/geometry', () => {
  it('intersects a sphere from outside at the near root', () => {
    const sphere = { kind: 'sphere' as const, center: vec3(0, 0, 10), radius: 2 };
    const hit = intersect(sphere, { origin: vec3(0, 0, 0), direction: unitZ }, 1e-3)!;
    expect(hit.t).toBeCloseTo(8, 12);
    expect(hit.normal.z).toBeCloseTo(-1, 12);
  });

  it('from inside returns the far root with outward normal', () => {
    const sphere = { kind: 'sphere' as const, center: vec3(0, 0, 0), radius: 2 };
    const hit = intersect(sphere, { origin: vec3(0, 0, 0), direction: unitZ }, 1e-3)!;
    expect(hit.t).toBeCloseTo(2, 12);
    expect(hit.normal.z).toBeCloseTo(1, 12);
  });

  it('misses a sphere off axis and respects tMin', () => {
    const sphere = { kind: 'sphere' as const, center: vec3(10, 0, 10), radius: 2 };
    expect(intersect(sphere, { origin: vec3(0, 0, 0), direction: unitZ }, 1e-3)).toBeNull();
    const behind = { kind: 'sphere' as const, center: vec3(0, 0, -10), radius: 2 };
    expect(intersect(behind, { origin: vec3(0, 0, 0), direction: unitZ }, 1e-3)).toBeNull();
  });

  it('intersects a unit quad and reports the winding normal', () => {
    const quad: QuadGeometry = {
      kind: 'quad',
      vertices: [vec3(1, 0, 5), vec3(-1, 0, 5), vec3(-1, 2, 5), vec3(1, 2, 5)],
    };
    const hit = intersect(quad, { origin: vec3(0, 1, 0), direction: unitZ }, 1e-3)!;
    expect(hit.t).toBeCloseTo(5, 12);
    // (v1−v0) × (v2−v0) = (−2,0,0) × (−2,2,0) → −z (facing the ray).
    expect(hit.normal.z).toBeCloseTo(-1, 12);
    expect(quadArea(quad)).toBeCloseTo(4, 12);
    // Outside the quad bounds: miss.
    expect(intersect(quad, { origin: vec3(3, 1, 0), direction: unitZ }, 1e-3)).toBeNull();
  });

  it('handles the measured (non-planar) Cornell left wall', () => {
    // Vertices verbatim from data/cornell-box/geometry.json — not coplanar.
    const wall: QuadGeometry = {
      kind: 'quad',
      vertices: [
        vec3(552.8, 0, 0),
        vec3(549.6, 0, 559.2),
        vec3(556, 548.8, 559.2),
        vec3(556, 548.8, 0),
      ],
    };
    const hit = intersect(wall, { origin: vec3(278, 273, 279.6), direction: vec3(1, 0, 0) }, 1e-3)!;
    expect(hit.t).toBeGreaterThan(270);
    expect(hit.normal.x).toBeLessThan(0); // front face points into the box
  });
});
