// The film: per-pixel XYZ accumulation and conversion to displayable sRGB.
// Accumulation is a plain add — in the unidirectional case one sample owns
// its pixel and there is no contention, on CPU or GPU (docs/overview/02).
// Accumulation and counting are split (design/09, decision 3): PT's `splat`
// counts per sample at the owned pixel; the light tracer's `deposit` is
// uncounted (its pixel is discovered, not owned) and each completed wave
// tallies one sample everywhere.

import { srgbEncode, xyzToLinearSrgb } from '../spectral';

export class Film {
  private readonly xyz: Float64Array;
  private readonly sampleCounts: Uint32Array;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.xyz = new Float64Array(width * height * 3);
    this.sampleCounts = new Uint32Array(width * height);
  }

  splat(px: number, py: number, contribution: readonly [number, number, number]): void {
    this.deposit(px, py, contribution);
    const i = py * this.width + px;
    this.sampleCounts[i] = this.sampleCounts[i]! + 1;
  }

  /** Uncounted accumulation — the light tracer's write (design/09). */
  deposit(px: number, py: number, contribution: readonly [number, number, number]): void {
    const i = py * this.width + px;
    this.xyz[i * 3] = this.xyz[i * 3]! + contribution[0];
    this.xyz[i * 3 + 1] = this.xyz[i * 3 + 1]! + contribution[1];
    this.xyz[i * 3 + 2] = this.xyz[i * 3 + 2]! + contribution[2];
  }

  /** One completed light wave = +1 sample at every pixel: each of the wave's
   * paths sampled every pixel's integral (the misses are its zeros), and the
   * slot grid makes paths-per-wave = pixel count (design/09, decisions 2–3). */
  tallyWave(): void {
    for (let i = 0; i < this.sampleCounts.length; i++) {
      this.sampleCounts[i] = this.sampleCounts[i]! + 1;
    }
  }

  /** Mean XYZ at a pixel (for tests and the future path microscope). */
  pixelXyz(px: number, py: number): [number, number, number] {
    const i = py * this.width + px;
    const n = Math.max(1, this.sampleCounts[i]!);
    return [this.xyz[i * 3]! / n, this.xyz[i * 3 + 1]! / n, this.xyz[i * 3 + 2]! / n];
  }

  /**
   * Gamma-encoded 8-bit sRGB rows. `exposure` scales linear values before
   * encoding — the light SPD's units are arbitrary (data/cornell-box/README),
   * so exposure is an honest free parameter, not hidden normalization.
   */
  toSrgbBytes(exposure: number): Uint8ClampedArray {
    const out = new Uint8ClampedArray(this.width * this.height * 3);
    for (let py = 0; py < this.height; py++) {
      for (let px = 0; px < this.width; px++) {
        const [r, g, b] = xyzToLinearSrgb(this.pixelXyz(px, py));
        const i = (py * this.width + px) * 3;
        out[i] = Math.round(srgbEncode(r * exposure) * 255);
        out[i + 1] = Math.round(srgbEncode(g * exposure) * 255);
        out[i + 2] = Math.round(srgbEncode(b * exposure) * 255);
      }
    }
    return out;
  }

  /** Binary PPM (P6) encoding — the simplest inspectable image format. */
  toPpm(exposure: number): Uint8Array {
    const header = new TextEncoder().encode(`P6\n${this.width} ${this.height}\n255\n`);
    const pixels = this.toSrgbBytes(exposure);
    const out = new Uint8Array(header.length + pixels.length);
    out.set(header);
    out.set(pixels, header.length);
    return out;
  }
}
