// Pixel filters (design/13 §4): the footprint and weighting of one pixel's
// question, as a separable 1-D profile — a declared density with its own
// inverse-CDF sampler, our measure discipline on the film square. The
// contract is filter importance sampling (§2): the sampler draws ∝ density,
// so every film sample carries weight 1 and the estimator's shape is
// filter-invariant. Negative-lobe filters (Mitchell) cannot satisfy the
// contract and are refused with a trigger (design/13 §2).
//
// `sample(lo, hi, u)` draws from the density RESTRICTED to [lo, hi] — the
// grid clips edge pixels' footprints to the film (design/13 §5), so the edge
// question is stated exactly: one uniform in, one offset out, no rejection,
// fixed axis budget, replay-stable.

/** A separable filter profile on [−radius, radius], in pixel units. */
export interface FilterProfile {
  readonly radius: number;
  /** The filter weight at offset t — the (unnormalized) density the sampler
   * draws proportionally to. Nonnegative (the FIS contract). */
  density(t: number): number;
  /** ∫ density over [lo, hi] — the clipped mass `cover` normalizes by. */
  mass(lo: number, hi: number): number;
  /** Inverse-CDF draw from density restricted to [lo, hi] ⊆ [−r, r]. */
  sample(lo: number, hi: number, u: number): number;
}

/**
 * The box: radius ½, constant weight — the parity occupant. Its cell never
 * clips (a half-pixel reach cannot leave the film), and `sample` reduces to
 * the first attempt's uniform-in-cell jitter exactly (design/13 §2).
 */
export const boxFilter: FilterProfile = {
  radius: 0.5,
  density(t) {
    return Math.abs(t) <= 0.5 ? 1 : 0;
  },
  mass(lo, hi) {
    return hi - lo;
  },
  sample(lo, hi, u) {
    return lo + u * (hi - lo);
  },
};

/** The tent's CDF from −1: F(t) = (1+t)²/2 below 0, 1 − (1−t)²/2 above. */
function tentCdf(t: number): number {
  return t <= 0 ? ((1 + t) * (1 + t)) / 2 : 1 - ((1 - t) * (1 - t)) / 2;
}

/**
 * The tent: radius 1, weight 1 − |t| falling linearly to zero — the
 * seam-proving second occupant (design/13 §4): its footprint genuinely
 * overlaps neighboring pixels, and interior tents form a partition of unity
 * (the witness). Closed-form piecewise inverse CDF, so the clipped draw is
 * exact: target = F(lo) + u·(F(hi) − F(lo)), inverted on the correct branch.
 */
export const tentFilter: FilterProfile = {
  radius: 1,
  density(t) {
    const a = Math.abs(t);
    return a <= 1 ? 1 - a : 0;
  },
  mass(lo, hi) {
    return tentCdf(hi) - tentCdf(lo);
  },
  sample(lo, hi, u) {
    const target = tentCdf(lo) + u * (tentCdf(hi) - tentCdf(lo));
    // F(0) = 1/2 splits the branches; each branch's quadratic inverts exactly.
    return target <= 0.5 ? Math.sqrt(2 * target) - 1 : 1 - Math.sqrt(2 * (1 - target));
  },
};
