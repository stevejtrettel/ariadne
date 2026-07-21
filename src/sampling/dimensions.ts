// The addressing scheme for primary sample space: which axis of [0,1)^∞ each
// stochastic decision reads. Axis indices are a pure function of (block, slot) —
// never of path history — which is what makes replay, low-discrepancy backends,
// and PSSMLT mutations possible. See docs/design/01-sample-coordinates.md.
//
// Quarried from first-attempt/src/sampling/dimensions.ts under the binding
// seed-compatibility constraint (docs/architecture/04-rewrite-plan.md §6):
// axis numbering is part of the first-attempt-parity contract and must not change.
//
// Named seam (doc 02 §15, at BDPT): the axis formula gains a subpath-region
// term — axis = subpath·REGION + (base | bounce block), camera region = 0,
// light region = 1 — with the current formula as the degenerate camera=0
// case, so nothing below renumbers. Media additionally require indexed
// decision families (stream.nullFlight(k)) for unbounded per-segment
// decisions; the named-slot scheme below assumes each slot is consumed at
// most once per bounce.

/** Number of axes in the per-sample base block (film, wavelength, lens, time). */
export const BASE_SIZE = 8;

/**
 * Axes per bounce block. Deliberate headroom so adding a decision does not
 * renumber existing axes (Cycles uses the same constant for the same reason).
 */
export const BOUNCE_STRIDE = 16;

/** Per-sample decisions, made once before the path starts. */
export enum BaseSlot {
  FilmX = 0,
  FilmY = 1,
  Wavelength = 2,
  LensU = 3,
  LensV = 4,
  Time = 5,
  // 6–7 reserved.
}

/**
 * The endpoint-block reading of the base slots (design/09, decision 1): a
 * path's first axes sample its _originating endpoint_. Camera paths read them
 * as film jitter + lens; light paths read the same axes as emission position
 * and emission direction. Aliases, not new slots — nothing renumbers, and a
 * light path's Wavelength axis is the same axis 2 a camera path reads.
 */
export const EndpointSlot = {
  EmissionPosU: BaseSlot.FilmX,
  EmissionPosV: BaseSlot.FilmY,
  EmissionDirU: BaseSlot.LensU,
  EmissionDirV: BaseSlot.LensV,
} as const;

/**
 * Per-bounce decisions. Slots 0–7 are surface-vertex decisions; slots 8–13 are
 * reserved for media (per-segment) decisions so the addressing already has room
 * for them; 14–15 are free headroom.
 */
export enum BounceSlot {
  BsdfLobe = 0,
  BsdfU = 1,
  BsdfV = 2,
  LightSelect = 3,
  LightU = 4,
  LightV = 5,
  Roulette = 6,
  // 7 reserved (surface).
  MediumDistance = 8,
  MediumChannel = 9,
  MediumPhaseU = 10,
  MediumPhaseV = 11,
  // 12–13 reserved (media), 14–15 free.
}

/** Axis of a per-sample (base block) decision. */
export function baseAxis(slot: BaseSlot): number {
  return slot;
}

/** Axis of a per-bounce decision. Bounces are numbered from 0. */
export function bounceAxis(bounce: number, slot: BounceSlot): number {
  if (bounce < 0 || !Number.isInteger(bounce)) {
    throw new RangeError(`bounce must be a non-negative integer, got ${bounce}`);
  }
  return BASE_SIZE + bounce * BOUNCE_STRIDE + slot;
}
