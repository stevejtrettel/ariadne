// The loci where events happen (doc 06, light-field side): shapes, intersection,
// and — with frame.ts — the surface frame at a hit. One of two modules (with
// propagator/) allowed ambient arithmetic; everything above treats positions and
// directions as opaque. Interfaces per doc 02 §5.

import { buildBVH } from '../accel';
import type { AABB } from '../accel';
import type { ErrorBound, Point, Tangent } from '../propagator';

/**
 * A local direction in a surface frame: a unit vec3 with z along the normal
 * (doc 02 §5). Unbased — the frame supplies the base. Materials live here and
 * never see ambient coordinates.
 */
export interface LocalDir {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * What a shape reports at an intersection — the facts geometry states once, so
 * consumers apply policy and never re-derive them (doc 02 §5). No identity: the
 * scene assigns that (the aggregate stamps `primId` on the `Hit`).
 */
export interface SurfacePoint {
  readonly t: number;
  readonly position: Point;
  /** Outward geometric normal, based at the position — NOT flipped toward the ray. */
  readonly normal: Tangent;
  /** The intersector's honest position-error bound — feeds `displace`. */
  readonly positionError: ErrorBound;
  /** Did the ray arrive on the outward side of the surface? */
  readonly frontFace: boolean;
}

/** A surface point with its identity stamped by the aggregate (for the microscope). */
export interface Hit extends SurfacePoint {
  readonly primId: number;
}

/**
 * A shape: geometric presence in the space (doc 05). A boundable, intersectable
 * primitive (design/10 D1) — `bounds()` for the spatial index, `intersect` the
 * query. This is exactly `accel`'s `Primitive<SurfacePoint>`.
 */
export interface Shape {
  bounds(): AABB;
  intersect(ray: Tangent, tMin: number, tMax: number): SurfacePoint | null;
}

/**
 * The scene's shapes behind one `intersect` — the aggregate IS a shape (doc 05,
 * "the aggregate is a primitive"), so an accelerator swaps in here transparently.
 * This linear one is the definition; the BVH will be a checked optimization over
 * it (the same hit, faster).
 */
export interface Aggregate {
  intersect(ray: Tangent, tMin: number, tMax: number): Hit | null;
  occluded(ray: Tangent, tMin: number, tMax: number): boolean;
}

/**
 * The analytic intersectors' declared position-error bound: the Wächter–Binder
 * clearance (256 f32 ulps ≈ 2^-15 relative, 2^-16 absolute floor), conservative
 * over their reprojected / base-vertex-last arithmetic (~140× measured margin,
 * exp-008; re-derived clean). Meshes will declare a looser bound.
 */
export const ANALYTIC_POSITION_ERROR: ErrorBound = { relative: 2 ** -15, absolute: 2 ** -16 };

/** The definition aggregate: test every shape, keep the closest hit. */
export function linearAggregate(shapes: readonly Shape[]): Aggregate {
  return {
    intersect(ray: Tangent, tMin: number, tMax: number): Hit | null {
      let best: Hit | null = null;
      let bound = tMax;
      for (let i = 0; i < shapes.length; i++) {
        const sp = shapes[i]!.intersect(ray, tMin, bound);
        if (sp !== null) {
          best = { ...sp, primId: i };
          bound = sp.t; // shrink the search to closer hits only
        }
      }
      return best;
    },
    occluded(ray: Tangent, tMin: number, tMax: number): boolean {
      for (const shape of shapes) {
        if (shape.intersect(ray, tMin, tMax) !== null) return true;
      }
      return false;
    },
  };
}

/**
 * The same `Aggregate`, backed by a binned-SAH BVH (design/10). A pure
 * optimization over `linearAggregate` — the two are checked identical
 * (design/10 §5). The BVH is generic (`accel/`); this stamps geometry's
 * `primId` (the primitive index) onto its result.
 */
export function bvhAggregate(shapes: readonly Shape[]): Aggregate {
  const bvh = buildBVH<SurfacePoint>(shapes);
  return {
    intersect(ray: Tangent, tMin: number, tMax: number): Hit | null {
      const r = bvh.intersect(ray, tMin, tMax);
      return r === null ? null : { ...r.hit, primId: r.index };
    },
    occluded(ray: Tangent, tMin: number, tMax: number): boolean {
      return bvh.occluded(ray, tMin, tMax);
    },
  };
}
