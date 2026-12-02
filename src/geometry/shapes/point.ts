// The point carrier: the degenerate 0-dimensional occupant, written on purpose
// (doc 05 §2 — "you write a trivial point-carrier, and it buys the single NEE
// path"). It cannot be intersected (a point is measure zero to every ray), so
// it is NOT a Shape: it exists only as a position-sampleable carrier, and the
// capability model handles the rest — emissive-hit abstains, NEE covers it
// exactly (doc 05 §4).

import { decomposedMeasure } from '../../measure';
import type { DecomposedMeasure } from '../../measure';
import type { Point } from '../../propagator';
import type { CarrierPoint } from '../geometry';

/**
 * The position measure of a point carrier: a single atom at `p`, mass 1 — the
 * categorical stratum, no density (a delta carries no fictional pdf). The spot
 * has no normal (honest absence, not a stand-in axis) and a zero error bound:
 * the position is exact, and there is no surface to displace off.
 */
export function pointPositions(p: Point): DecomposedMeasure<CarrierPoint, 'area'> {
  const at: CarrierPoint = {
    position: p,
    normal: null,
    positionError: { relative: 0, absolute: 0 },
  };
  return decomposedMeasure({ atoms: [{ point: at, mass: 1 }] });
}
