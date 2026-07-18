// Pinhole camera from the published Cornell parameters: a film of physical
// size filmWidth × filmHeight at focalLength in front of the pinhole. The
// basis is right-handed with right = direction × up, which for the Cornell
// data (direction +z, up +y) puts world −x on screen right — matching the
// published photographs (green wall right, red wall left).

import type { Ray } from '../geometry/primitives';
import type { Vec3 } from '../geometry/vec';
import { add, cross, dot, length, negate, normalize, scale, sub } from '../geometry/vec';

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

/** A scene point connected to the pinhole (design/09, decision 4): the
 * film-point inverse map plus the importance evaluation — the camera's half
 * of a light-path splat. */
export interface CameraConnection {
  /** Unit direction from the scene point toward the pinhole. */
  readonly toCamera: Vec3;
  /** Distance from the scene point to the pinhole. */
  readonly distance: number;
  /** Pixel containing the film point, for a width × height image. */
  readonly pixelX: number;
  readonly pixelY: number;
  /** The continuous film coordinates the pixel was floored from — the
   * binning comparand (design/07 amendment): a film point within f32 noise
   * of an integer boundary can bin differently across the bridge. */
  readonly filmX: number;
  readonly filmY: number;
  /** cos θ between the connection and `forward`, measured at the pinhole. */
  readonly cosTheta: number;
  /** W_e = fl² / (A_film · cos³θ): the pinhole importance in the
   * film-average-radiance convention — a property of the camera alone, no
   * pixel-grid knowledge (design/09's derivation, cross-checked against
   * Mitsuba's perspective sensor; docs/references/light-transport.md). The
   * splat's 1/d² is the propagator's measure conversion, not the camera's. */
  readonly importance: number;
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

  /** The pinhole position — the target of light-path visibility rays. */
  get position(): Vec3 {
    return this.spec.position;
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

  /** Connect a scene point to the pinhole: the exact inverse of
   * `generateRay`'s forward map (ω → sx, sy → pixel), plus the importance.
   * Null when the point is behind the camera or its film point falls
   * outside the image — the connection then contributes nothing. */
  connect(point: Vec3, width: number, height: number): CameraConnection | null {
    const span = sub(point, this.spec.position);
    const distance = length(span);
    if (distance === 0) return null;
    const omega = scale(span, 1 / distance); // unit, pinhole → point
    const cosTheta = dot(omega, this.forward);
    if (cosTheta <= 0) return null;
    // generateRay's unnormalized direction is fl·forward + sx·fw·right +
    // sy·fh·up, with right and upOrtho orthogonal to forward — so scaling ω
    // back onto the film plane (t = fl / cosθ) recovers sx and sy exactly.
    const t = this.spec.focalLength / cosTheta;
    const sx = (dot(omega, this.right) * t) / this.spec.filmWidth;
    const sy = (dot(omega, this.upOrtho) * t) / this.spec.filmHeight;
    const filmX = (sx + 0.5) * width; // the forward map's px + jitter
    const filmY = (0.5 - sy) * height;
    if (filmX < 0 || filmX >= width || filmY < 0 || filmY >= height) return null;
    const aFilm = this.spec.filmWidth * this.spec.filmHeight;
    return {
      toCamera: negate(omega),
      distance,
      pixelX: Math.floor(filmX),
      pixelY: Math.floor(filmY),
      filmX,
      filmY,
      cosTheta,
      importance:
        (this.spec.focalLength * this.spec.focalLength) / (aFilm * cosTheta * cosTheta * cosTheta),
    };
  }
}
