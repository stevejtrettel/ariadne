// Direction measures — the warps that state densities on directions, and the
// one sanctioned way to carry a chart-stated measure out to based Tangents
// (the walk's currency). Charts are PRIVATE to whoever defines a measure
// (doc 02 §7: frames optional — a flame has no normal): a surface occupant
// states its physics in the frame its normal gives it; a point source needs no
// frame at all, and none appears in any interface.
//
// One writer per warp (doc 02 §9): the cosine hemisphere serves both the
// diffuse material (chart-local, materials/diffuse.ts) and the area light's
// emission (through its frame, endpoints/emitters/area.ts).

import { density } from '../measure';
import type { AbsolutelyContinuous } from '../measure';
import type { Point, Tangent } from '../propagator';
import type { Frame } from './frame';
import type { LocalDir } from './geometry';

/** Cosine-weighted hemisphere: the polar map r = √u, φ = 2πv, z = √(1−u), with
 * density cosθ/π = z/π. Chart-local (z along the normal), λ-independent. */
export const cosineHemisphere: AbsolutelyContinuous<LocalDir, 'solid-angle'> = {
  mass: 1,
  sample(within) {
    const u = within[0]!;
    const v = within[1]!;
    const r = Math.sqrt(u);
    const phi = 2 * Math.PI * v;
    const wi: LocalDir = {
      x: r * Math.cos(phi),
      y: r * Math.sin(phi),
      z: Math.sqrt(Math.max(0, 1 - u)),
    };
    return { point: wi, density: density<'solid-angle'>(wi.z / Math.PI) };
  },
  density(wi) {
    return density<'solid-angle'>(wi.z > 0 ? wi.z / Math.PI : 0);
  },
};

/**
 * Push a chart-stated direction measure out to based Tangents through a frame.
 * The frame is an isometry of the direction sphere, so solid angle is
 * preserved and densities carry over unchanged — a pure reparameterization,
 * not a conversion (no Jacobian). The chart stays private to the occupant that
 * owns the frame.
 */
export function directionsThroughFrame(
  chart: AbsolutelyContinuous<LocalDir, 'solid-angle'>,
  frame: Frame,
): AbsolutelyContinuous<Tangent, 'solid-angle'> {
  return {
    mass: chart.mass,
    sample(within) {
      const s = chart.sample(within);
      return { point: frame.toAmbient(s.point), density: s.density };
    },
    density(t) {
      return chart.density(frame.toLocal(t));
    },
  };
}

/**
 * The uniform measure on the whole direction sphere at `p`, as based Tangents:
 * density 1/(4π) everywhere. The map z = 1 − 2u (uniform in the z-marginal —
 * Archimedes), φ = 2πv. Frameless on purpose: an isotropic measure has no
 * distinguished axis, so the parameterization below is bookkeeping that never
 * leaves this function.
 */
export function uniformSphereAt(p: Point): AbsolutelyContinuous<Tangent, 'solid-angle'> {
  const pdf = density<'solid-angle'>(1 / (4 * Math.PI));
  return {
    mass: 1,
    sample(within) {
      const u = within[0]!;
      const v = within[1]!;
      const z = 1 - 2 * u;
      const r = Math.sqrt(Math.max(0, 1 - z * z));
      const phi = 2 * Math.PI * v;
      return {
        point: { base: p, dir: { x: r * Math.cos(phi), y: r * Math.sin(phi), z } },
        density: pdf,
      };
    },
    density: () => pdf,
  };
}
