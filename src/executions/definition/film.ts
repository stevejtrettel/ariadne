// The reference film (design/13 §7): the ledger — cells under the grid's
// indexing plus the counting discipline. The measurement asks, the estimator
// answers, THIS remembers. A cell folds `Contribution`s and reports a value;
// what it stores is a representation choice (the pluggable-pixel freedom),
// while counting is the film's, not the cell's (design/09 decision 3, carried
// forward): owned adds count per sample; splats deposit uncounted and a wave
// counts every pixel at once (+1 spp everywhere — valid because a wave runs
// one light path per slot).

import type { Contribution } from '../../measurement';
import { xyzContribution } from '../../spectral';
import type { CieObserver } from '../../spectral';

/** One cell of the ledger: fold answers at one location, report the running
 * total. Occupants beyond XYZ (spectral-histogram, variance, AOV cells) pin
 * this contract later (design/13 §7). */
export interface PixelCell<V> {
  fold(c: Contribution): void;
  report(): V;
}

export interface Film<V> {
  /** An owned-pixel sample (the path tracer's write): fold and count. */
  addSample(c: Contribution): void;
  /** A discovered-pixel deposit (the light tracer's splat, its filter weight
   * already in `c.value`): fold, uncounted. */
  splat(c: Contribution): void;
  /** One light wave completed: +1 count everywhere (design/09 decision 3). */
  countWave(): void;
  /** Every cell's running total with its count; the mean and any display
   * conversion are the development's (design/13 §8). */
  report(): readonly { readonly value: V; readonly count: number }[];
}

/** The ledger: `width × height` cells from one factory. */
export function film<V>(width: number, height: number, cell: () => PixelCell<V>): Film<V> {
  const cells = Array.from({ length: width * height }, cell);
  const counts = new Array<number>(width * height).fill(0);
  return {
    addSample(c) {
      cells[c.pixel]!.fold(c);
      counts[c.pixel]!++;
    },
    splat(c) {
      cells[c.pixel]!.fold(c);
    },
    countWave() {
      for (let i = 0; i < counts.length; i++) counts[i]!++;
    },
    report() {
      return cells.map((cellI, i) => ({ value: cellI.report(), count: counts[i]! }));
    },
  };
}

/** The first cell occupant: CIE-convert each spectral contribution as it
 * lands and accumulate XYZ — the census behavior (design/09's per-sample
 * wavelength-pdf division and conversion, design/13 §7). */
export function xyzCell(observer: CieObserver): () => PixelCell<[number, number, number]> {
  return () => {
    let x = 0;
    let y = 0;
    let z = 0;
    return {
      fold(c: Contribution) {
        const [cx, cy, cz] = xyzContribution(observer, c.λ, c.value);
        x += cx / c.wavelengthPdf;
        y += cy / c.wavelengthPdf;
        z += cz / c.wavelengthPdf;
      },
      report(): [number, number, number] {
        return [x, y, z];
      },
    };
  };
}
