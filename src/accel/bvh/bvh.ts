// A binned surface-area-heuristic binary BVH — the `definition` runtime's
// acceleration structure (design/10). Generic over boundable + intersectable
// primitives, so meshes, analytic shapes, and SDFs all use it unchanged; it
// knows nothing of what a primitive *is*. It is a pure optimization over brute
// force — checked `=== linearAggregate` (design/10 §5) — so build and traversal
// are recursive and obviously correct; speed is the `optimized` runtime's
// measured concern (D3), not this one's.

import type { Point, Tangent } from '../../propagator';
import type { AABB } from '../aabb';
import { EMPTY_AABB, centroid, slabHit, surfaceArea, union, unionPoint } from '../aabb';

/** Any hit a primitive reports carries its distance, for ordering. */
export interface Timed {
  readonly t: number;
}

/** A boundable, intersectable primitive — the whole interface the BVH needs. */
export interface Primitive<H extends Timed> {
  bounds(): AABB;
  intersect(ray: Tangent, tMin: number, tMax: number): H | null;
}

/** The closest hit and which primitive produced it. */
export interface BvhHit<H extends Timed> {
  readonly index: number;
  readonly hit: H;
}

export interface BVH<H extends Timed> {
  intersect(ray: Tangent, tMin: number, tMax: number): BvhHit<H> | null;
  occluded(ray: Tangent, tMin: number, tMax: number): boolean;
}

type Node<H extends Timed> =
  | { readonly kind: 'leaf'; readonly bounds: AABB; readonly prims: readonly number[] }
  | {
      readonly kind: 'internal';
      readonly bounds: AABB;
      readonly left: Node<H>;
      readonly right: Node<H>;
    };

const N_BINS = 12;
const MAX_LEAF = 4;

function axisValue(p: Point, ax: number): number {
  return ax === 0 ? p.x : ax === 1 ? p.y : p.z;
}

function longestAxis(box: AABB): number {
  const dx = box.max.x - box.min.x;
  const dy = box.max.y - box.min.y;
  const dz = box.max.z - box.min.z;
  return dx >= dy && dx >= dz ? 0 : dy >= dz ? 1 : 2;
}

export function buildBVH<H extends Timed>(primitives: readonly Primitive<H>[]): BVH<H> {
  const boxes = primitives.map((p) => p.bounds());
  const centroids = boxes.map(centroid);

  function nodeBounds(indices: readonly number[]): AABB {
    let b = EMPTY_AABB;
    for (const i of indices) b = union(b, boxes[i]!);
    return b;
  }

  function build(indices: number[]): Node<H> {
    const bounds = nodeBounds(indices);
    if (indices.length <= 2) return { kind: 'leaf', bounds, prims: indices };

    let cb = EMPTY_AABB;
    for (const i of indices) cb = unionPoint(cb, centroids[i]!);
    const axis = longestAxis(cb);
    const lo = axisValue(cb.min, axis);
    const extent = axisValue(cb.max, axis) - lo;
    if (extent <= 0) return { kind: 'leaf', bounds, prims: indices }; // centroids coincide

    const binOf = (i: number): number => {
      const b = Math.floor((N_BINS * (axisValue(centroids[i]!, axis) - lo)) / extent);
      return b < 0 ? 0 : b >= N_BINS ? N_BINS - 1 : b;
    };
    const binCount = Array.from({ length: N_BINS }, () => 0);
    const binBox = Array.from({ length: N_BINS }, () => EMPTY_AABB);
    for (const i of indices) {
      const b = binOf(i);
      binCount[b]!++;
      binBox[b] = union(binBox[b]!, boxes[i]!);
    }

    // SAH over the N_BINS-1 candidate splits
    let bestCost = Infinity;
    let bestSplit = -1;
    for (let k = 1; k < N_BINS; k++) {
      let lB = EMPTY_AABB;
      let rB = EMPTY_AABB;
      let lN = 0;
      let rN = 0;
      for (let j = 0; j < k; j++) {
        lB = union(lB, binBox[j]!);
        lN += binCount[j]!;
      }
      for (let j = k; j < N_BINS; j++) {
        rB = union(rB, binBox[j]!);
        rN += binCount[j]!;
      }
      if (lN === 0 || rN === 0) continue;
      const cost = lN * surfaceArea(lB) + rN * surfaceArea(rB);
      if (cost < bestCost) {
        bestCost = cost;
        bestSplit = k;
      }
    }

    const leafCost = indices.length * surfaceArea(bounds);
    if (bestSplit < 0 || (bestCost >= leafCost && indices.length <= MAX_LEAF)) {
      return { kind: 'leaf', bounds, prims: indices };
    }

    const left: number[] = [];
    const right: number[] = [];
    for (const i of indices) (binOf(i) < bestSplit ? left : right).push(i);
    return { kind: 'internal', bounds, left: build(left), right: build(right) };
  }

  const root =
    primitives.length === 0 ? null : build(Array.from({ length: primitives.length }, (_, i) => i));

  function closest(node: Node<H>, ray: Tangent, tMin: number, tMax: number): BvhHit<H> | null {
    if (!slabHit(node.bounds, ray.base, ray.dir, tMin, tMax)) return null;
    if (node.kind === 'leaf') {
      let best: BvhHit<H> | null = null;
      let bound = tMax;
      for (const i of node.prims) {
        const h = primitives[i]!.intersect(ray, tMin, bound);
        if (h !== null) {
          best = { index: i, hit: h };
          bound = h.t;
        }
      }
      return best;
    }
    const l = closest(node.left, ray, tMin, tMax);
    const r = closest(node.right, ray, tMin, l !== null ? l.hit.t : tMax);
    return r ?? l;
  }

  function anyHit(node: Node<H>, ray: Tangent, tMin: number, tMax: number): boolean {
    if (!slabHit(node.bounds, ray.base, ray.dir, tMin, tMax)) return false;
    if (node.kind === 'leaf') {
      for (const i of node.prims) {
        if (primitives[i]!.intersect(ray, tMin, tMax) !== null) return true;
      }
      return false;
    }
    return anyHit(node.left, ray, tMin, tMax) || anyHit(node.right, ray, tMin, tMax);
  }

  return {
    intersect(ray, tMin, tMax) {
      return root === null ? null : closest(root, ray, tMin, tMax);
    },
    occluded(ray, tMin, tMax) {
      return root !== null && anyHit(root, ray, tMin, tMax);
    },
  };
}
