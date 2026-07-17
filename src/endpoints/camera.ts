// Pinhole camera from the published Cornell parameters: a film of physical
// size filmWidth × filmHeight at focalLength in front of the pinhole. The
// basis is right-handed with right = direction × up, which for the Cornell
// data (direction +z, up +y) puts world −x on screen right — matching the
// published photographs (green wall right, red wall left).

import type { Ray } from '../geometry/primitives';
import type { Vec3 } from '../geometry/vec';
import { add, cross, normalize, scale } from '../geometry/vec';

/** The published Cornell camera parameterization: pinhole, physical film
 * size at focal distance. A delta endpoint in both position and direction —
 * the estimator treats the first hit like a hit after a specular bounce. */
export interface PinholeCameraSpec {
  readonly position: Vec3;
  readonly direction: Vec3;
  readonly up: Vec3;
  readonly focalLength: number;
  readonly filmWidth: number;
  readonly filmHeight: number;
}

export class PinholeCamera {
  private readonly right: Vec3;
  private readonly upOrtho: Vec3;
  private readonly forward: Vec3;

  constructor(private readonly spec: PinholeCameraSpec) {
    this.forward = normalize(spec.direction);
    this.right = normalize(cross(this.forward, spec.up));
    this.upOrtho = cross(this.right, this.forward);
  }

  /** The ray through pixel (px, py) at film jitter (ux, uy) ∈ [0,1)², for an
   * image of width × height pixels. Screen y grows downward. */
  generateRay(
    px: number,
    py: number,
    width: number,
    height: number,
    jitter: readonly [number, number],
  ): Ray {
    const sx = (px + jitter[0]) / width - 0.5;
    const sy = 0.5 - (py + jitter[1]) / height;
    const direction = normalize(
      add(
        add(
          scale(this.forward, this.spec.focalLength),
          scale(this.right, sx * this.spec.filmWidth),
        ),
        scale(this.upOrtho, sy * this.spec.filmHeight),
      ),
    );
    return { origin: this.spec.position, direction };
  }
}
