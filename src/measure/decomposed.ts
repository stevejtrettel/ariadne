// The measure vocabulary: `DecomposedMeasure` — one generic object for every
// random decision (doc 02 §3, design/11 §1). A measure on a space X against a
// reference measure m, presented in its Lebesgue decomposition: finitely many
// atoms + finitely many curves (arclength) + an absolutely-continuous part.
//
// Scalar throughout, on purpose (design/11 §4): a density is dP/dm, a real
// number with no wavelength — probability is colourless. The spectral value
// that rides on a sampled point (a BSDF f, an emitted L_e) lives with the
// occupant (materials/, endpoints/), *beside* this measure, never inside it.
// That is what keeps the referee below (design/11 §8) value-blind and generic.
//
// Carrier hypothesis (doc 02 §3): the singular part is finitely many atoms plus
// finitely many rectifiable curves — no fractal supports.

import type { Density, Measure } from './measure';

/** The three stratum letters, with 2 / 1 / 0 free dimensions (design/11 §2). */
export type Component = 'smooth' | 'curve' | 'atom';

/** A point mass: a delta at `point` carrying selection weight `mass`. */
export interface Atom<X> {
  readonly point: X;
  readonly mass: number;
}

/**
 * A rectifiable curve with an arclength density — the 1-dimensional singular
 * part. Present as a slot for the generality (design/11 §1), but empty for
 * every occupant in the present census: arclength sampling and membership are
 * deferred to the first curve-supported occupant (an ideal fibre / line light,
 * doc 02 §15, design/11 §10). Only `mass` is carried now, so the selector can
 * account for a curve's total measure; a *selected* curve is a not-yet-built
 * path (the sampler throws, and nothing populates `curves` today). Regains a
 * type parameter `Curve<X>` (arclength `sample(uArc): {point: X, …}`) at that
 * first occupant; a bare `{ mass }` is all the present census needs.
 */
export interface Curve {
  readonly mass: number;
}

/**
 * The absolutely-continuous part: a density against m, with its own sampler.
 * `sample` warps the within-axes to a point and reports its density; `density`
 * evaluates that same density at a *foreign* point (the NEE/MIS question). The
 * two are one occupant's, one writer (design/11 §5) — the warp and its pdf must
 * agree by construction, so they are supplied together.
 */
export interface AbsolutelyContinuous<X, M extends Measure> {
  /** Total AC probability ∫ density dm — the selector's weight for this part. */
  readonly mass: number;
  sample(within: readonly number[]): { readonly point: X; readonly density: Density<M> };
  density(point: X): Density<M>;
}

/** What `sample` returns: the marked component, the sampled point, its pdf. */
export interface DecomposedSample<X, M extends Measure> {
  readonly component: Component;
  /** Which atom / curve was drawn; 0 for the single 'smooth' component. */
  readonly index: number;
  readonly point: X;
  /** pdf at `point` for 'smooth'/'curve'; null for 'atom' — a delta is
   * categorical and carries no fictional density (design/11 §3). */
  readonly pdf: Density<M> | null;
  /** P(this component was selected) = its mass / the total mass. */
  readonly selectProb: number;
}

/**
 * A measure on X against reference measure m, in Lebesgue decomposition.
 */
export interface DecomposedMeasure<X, M extends Measure> {
  readonly atoms: readonly Atom<X>[];
  readonly curves: readonly Curve[];
  readonly ac: AbsolutelyContinuous<X, M> | null;
  /** The total measure Σ(atom masses) + Σ(curve masses) + (ac mass). May be < 1
   * in general; the deficit is the absorption/termination outcome (design/11
   * §2/§10). Exactly 1 for every present occupant (they always scatter). */
  readonly total: number;
  /** Draw from the whole measure: `select` picks a component by cumulative
   * mass, `within` samples inside a curve/AC component (design/11 §2). */
  sample(select: number, within: readonly number[]): DecomposedSample<X, M>;
  /** The AC density at a foreign point — the only component a continuous point
   * can evaluate (probability zero of landing on an atom or curve). Null ⇔ no
   * AC part ⇔ this measure is delta (design/11 §3). */
  density(point: X): Density<M> | null;
}

/**
 * Assemble a `DecomposedMeasure` from its parts. This is the single
 * implementation of the two-level draw (design/11 §2), reused by every
 * occupant: a material builds one and reads back `{component, point, pdf}`, then
 * attaches its spectral value. One writer for the sampling logic (doc 02 §9).
 */
export function decomposedMeasure<X, M extends Measure>(parts: {
  readonly atoms?: readonly Atom<X>[];
  readonly curves?: readonly Curve[];
  readonly ac?: AbsolutelyContinuous<X, M> | null;
}): DecomposedMeasure<X, M> {
  const atoms = parts.atoms ?? [];
  const curves = parts.curves ?? [];
  const ac = parts.ac ?? null;
  const total =
    atoms.reduce((s, a) => s + a.mass, 0) +
    curves.reduce((s, c) => s + c.mass, 0) +
    (ac ? ac.mass : 0);

  return {
    atoms,
    curves,
    ac,
    total,
    density(point: X): Density<M> | null {
      return ac ? ac.density(point) : null;
    },
    sample(select: number, within: readonly number[]): DecomposedSample<X, M> {
      // One uniform walks the cumulative masses over ALL components at once
      // (design/11 §2). Scaling by `total` renormalizes when total < 1, so a
      // present (total = 1) occupant always lands in a real component.
      let c = select * total;
      for (let i = 0; i < atoms.length; i++) {
        const a = atoms[i]!;
        if (c < a.mass) {
          return { component: 'atom', index: i, point: a.point, pdf: null, selectProb: a.mass / total };
        }
        c -= a.mass;
      }
      for (let j = 0; j < curves.length; j++) {
        const cu = curves[j]!;
        if (c < cu.mass) {
          throw new Error('DecomposedMeasure: curve sampling has no occupant yet (design/11 §10)');
        }
        c -= cu.mass;
      }
      if (ac) {
        const { point, density } = ac.sample(within);
        return { component: 'smooth', index: 0, point, pdf: density, selectProb: ac.mass / total };
      }
      // Floating-point residue past the last atom with no AC part: the last
      // atom owns the top boundary.
      const last = atoms.length - 1;
      if (last >= 0) {
        const a = atoms[last]!;
        return { component: 'atom', index: last, point: a.point, pdf: null, selectProb: a.mass / total };
      }
      throw new Error('DecomposedMeasure: an empty measure has nothing to sample');
    },
  };
}
