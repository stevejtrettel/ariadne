// The pinhole: the census sensor (doc 03 §1 — a pose and a response, no body).
// Film plane at distance `focalLength` along `forward`, physical size
// filmWidth × filmHeight (the first-attempt parameterization, kept because
// design/09's importance derivation is stated in it — re-derived here, not
// copied).
//
// All ambient arithmetic routes through the oriented Frame (geometry/frame.ts)
// and the propagator's connect — the chart boundary holds (doc 02 §4/§5): this
// file computes only on LocalDir components, which are plain chart numbers.
//
// The importance factor (design/09, derived for the film-average convention
// I_j = (1/A_j)∫ L dA_f, cross-checked against Mitsuba's perspective sensor):
// a film area element at angle θ off forward subtends dA_f = (fl²/cos³θ) dω,
// so the camera's own factor in a point-to-pinhole connection is
//   W_e = fl² / (A_film · cos³θ)
// — a property of the camera alone. The 1/d² (in general, 1/spreading) and the
// scene-side cosine stay with the estimator's connection throughput.

import type { Point, Propagator, Vec3 } from '../../propagator';
import { frameFromForwardUp } from '../../geometry';
import type { Sensor, SensorConnection, SensorSample } from './sensor';

export interface PinholePose {
  readonly position: Point;
  readonly forward: Vec3;
  /** Which way is up on the film; must not be parallel to `forward`. */
  readonly up: Vec3;
  /** Distance from the pinhole to the film plane, along `forward`. */
  readonly focalLength: number;
  /** Physical film size; aspect ratio is filmWidth / filmHeight. */
  readonly filmWidth: number;
  readonly filmHeight: number;
}

/** The pinhole sensor, authored in the space of `propagator` (the measurement
 * inherits the scene's coherence obligation, doc 03 §2). */
export function pinhole(pose: PinholePose, propagator: Propagator): Sensor {
  const { focalLength: fl, filmWidth, filmHeight } = pose;
  const frame = frameFromForwardUp(pose.position, pose.forward, pose.up);
  const filmArea = filmWidth * filmHeight;

  return {
    sampleRay(s: SensorSample) {
      // The pinhole consumes only the film point (no aperture, no shutter —
      // s.lens and s.time are the thin-lens/time occupants', design/13 §3).
      // In the oriented frame: x right, y up, z = fl forward.
      const lx = (s.film.u - 0.5) * filmWidth;
      const ly = (s.film.v - 0.5) * filmHeight;
      const len = Math.sqrt(lx * lx + ly * ly + fl * fl);
      return frame.toAmbient({ x: lx / len, y: ly / len, z: fl / len });
    },
    connect(p: Point) {
      const out: SensorConnection[] = [];
      for (const c of propagator.connect(pose.position, p)) {
        const d = frame.toLocal(c.segment.tangent); // departure direction, chart-local
        if (d.z <= 0) continue; // behind the film plane
        // Central projection onto the film plane — the exact inverse of
        // sampleRay's film→direction map.
        const u = (d.x * fl) / (d.z * filmWidth) + 0.5;
        const v = (d.y * fl) / (d.z * filmHeight) + 0.5;
        if (u < 0 || u > 1 || v < 0 || v > 1) continue; // off-film: honest miss
        out.push({
          film: { u, v },
          importance: (fl * fl) / (filmArea * d.z * d.z * d.z), // fl²/(A_film·cos³θ)
          connection: c,
        });
      }
      return out;
    },
  };
}
