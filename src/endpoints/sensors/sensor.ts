// The respond role (doc 02 §7, doc 03 §1): the camera as a light run backwards.
// Underneath it is the same two-step source (a position atom at the pinhole, a
// smooth direction measure over the view), but its honest face is different —
// a sensor is addressed by FILM POINT, not by spot, because the film
// parameterization is what the estimator touches (walkthrough 2026-07-21).
// The pixel grid is the measurement's (Stage 3); film coordinates here are the
// continuous (u,v) ∈ [0,1]² the grid later bins.

import type { Connection, Point, Tangent } from '../../propagator';

/** A point on the film, in continuous film coordinates: u ∈ [0,1] left→right,
 * v ∈ [0,1] bottom→top. The pixel grid (measurement/) bins these later. */
export interface FilmPoint {
  readonly u: number;
  readonly v: number;
}

/**
 * Everything a sensor may consume to produce a ray (design/13 §3) — the
 * record exists so the contract never changes signature again: the pinhole
 * reads only `film`; the thin lens (named second occupant) will read `lens`
 * (axes LensU/V, reserved since design/01); a shutter will read `time` (axis
 * Time, likewise). Reserved fields are supplied and ignored, never optional —
 * compiled-output explicitness (design/12 §0).
 */
export interface SensorSample {
  readonly film: FilmPoint;
  readonly lens: { readonly u: number; readonly v: number };
  readonly time: number;
}

/**
 * One way a scene point images onto the film (per-connection, so a curved
 * space's multiple images each appear — the S³ ghost image falls out of the
 * loop, doc 02 §7).
 */
export interface SensorConnection {
  /** Where the connection lands on the film. */
  readonly film: FilmPoint;
  /** The sensor's own importance factor W_e — for the pinhole,
   * fl²/(A_film·cos³θ) in the film-average convention (design/09, derived).
   * The transport part (1/spreading, the connection cosine, visibility) is
   * NOT here: it belongs to the estimator's connection throughput. Scalar —
   * the present sensors respond achromatically. */
  readonly importance: number;
  /** The propagator's connection from the sensor position to the scene point:
   * carries the segment (for the visibility ray) and `spreading`. */
  readonly connection: Connection;
}

export interface Sensor {
  /** The ray that samples the radiance arriving at `s.film` — the from-camera
   * subpath start. Filter-importance-sampled film points make the pixel
   * estimator the plain average of arriving radiance (weight 1 per sample —
   * design/13 §2, generalizing design/09's film-average convention). */
  sampleRay(s: SensorSample): Tangent;
  /** Every way `p` images onto the film: empty when out of view or behind the
   * sensor (honest abstention, doc 05 §4). The light tracer splats through
   * these; `connect` is the exact inverse of `sampleRay`'s film→direction map,
   * and the round-trip witness holds the pair together. */
  connect(p: Point): readonly SensorConnection[];
}
