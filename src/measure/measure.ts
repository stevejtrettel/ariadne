// The density algebra: a closed operation set, small enough to read in one
// sitting, and the only place measure conversions exist. Interface per
// docs/architecture/02-component-architecture.md §3 (reviewed; first code
// occupant here, rewrite stage 1 — docs/architecture/04-rewrite-plan.md §7).
//
// A density is meaningless without its measure; a probability expressed in
// solid angle is not comparable to one expressed in area. The brands below
// police *assignment* — mixing measures without a propagator-supplied
// conversion is a type error. Enforcement honesty (doc 02 §3): a TypeScript
// intersection brand is a subtype of number, so raw arithmetic silently
// strips the brand and compiles. The brand polices assignment, not motion;
// closure comes from the type-aware lint rule of doc 02 §13 (arithmetic on
// Density/Jacobian-typed operands banned outside measure/ and the estimator
// layer's declared throughput-fold sites), an obligation doc 04 carries until
// the rule lands with its first cross-module consumers.

/**
 * The measures densities live in. 'volume', 'length', and 'discrete' join
 * with their occupants (media, multi-emitter) — a free union extension. The
 * canonical measure on a path stratum is the per-vertex canonical product
 * (doc 00 §4). Note the carrier caveat (doc 02 §3): chromatic media later
 * change the *carrier* of Density to per-lane values — a signature migration
 * recorded in the §15 ledger, not a union extension.
 */
export type Measure = 'solid-angle' | 'area';

/** A probability density together with the measure it lives in. */
export type Density<M extends Measure> = number & { readonly __measure: M };

/**
 * The Radon–Nikodym derivative dF/dT along the minting germ: the number J
 * satisfying Density<T> = Density<F> · J. Minted ONLY by propagator/geometry
 * code — the solid-angle→area mint is |cosθ|/spreading, the area→solid-angle
 * mint spreading/|cosθ| (doc 02 §3's value convention). The brand cannot
 * carry the *germ*: a Jacobian minted for one germ type-checks against a
 * density from another — a comment-level obligation at mint sites.
 */
export type Jacobian<From extends Measure, To extends Measure> = number & {
  readonly __from: From;
  readonly __to: To;
};

/**
 * Brand a raw number as a density. Mint sites are the sampled operations
 * that own the distribution (a sampler stating its own pdf) — never
 * downstream arithmetic.
 */
export function density<M extends Measure>(value: number): Density<M> {
  return value as Density<M>;
}

/**
 * Brand a raw number as a conversion Jacobian. Mint sites are propagator and
 * geometry code only (doc 02 §3) — the two owners of the geometric factors a
 * conversion is made of (spreading is the propagator's, |cosθ| the surface's).
 */
export function jacobian<F extends Measure, T extends Measure>(value: number): Jacobian<F, T> {
  return value as Jacobian<F, T>;
}

/**
 * Convert a density between measures: Density<T> = Density<F> · J.
 *
 * `NoInfer` on the Jacobian's From-measure is load-bearing, not style:
 * without it TypeScript unifies F across both arguments into a measure
 * *union* ('solid-angle' | 'area'), and a mismatched conversion compiles —
 * the exact bug this signature exists to reject. F is inferred from the
 * density alone; the Jacobian must then match it. (Found while testing the
 * doc 02 §3 sketch; the interface's stated semantics are unchanged.)
 */
export function convert<F extends Measure, T extends Measure>(
  d: Density<F>,
  j: Jacobian<NoInfer<F>, T>,
): Density<T> {
  return (d * j) as Density<T>;
}

/**
 * The sole SANCTIONED comparison path: ratios of same-measure densities.
 * MIS weights consume these; comparing densities across measures without
 * `convert` is exactly the bug class this module exists to make unwritable.
 * (`NoInfer` for the same reason as `convert`: M comes from `a` alone, so a
 * cross-measure ratio is a type error rather than a silent union widening.)
 */
export function ratio<M extends Measure>(a: Density<M>, b: Density<NoInfer<M>>): number {
  return a / b;
}
