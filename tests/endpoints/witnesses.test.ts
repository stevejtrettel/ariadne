// Hand-derived witnesses for the endpoint occupants (walkthrough 2026-07-21):
// what "correct" means for the carrier position measures, the area light, the
// point light, and the pinhole, pinned by direct computation independent of
// the first attempt (doc 04 §7). The statistical χ² referees live in the
// verify tier.

import { describe, expect, it } from 'vitest';

import { areaLight, pinhole, pointLight } from '../../src/endpoints';
import { ANALYTIC_POSITION_ERROR, pointPositions, quadPositions } from '../../src/geometry';
import { euclidean } from '../../src/propagator';
import type { Point, Tangent, Vec3 } from '../../src/propagator';
import { ConstantSpectrum } from '../../src/spectral';
import type { SpectralSample } from '../../src/spectral';

const λ: SpectralSample = [500, 600, 700, 450];
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const unit = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
/** A pinhole consumes only the film point; lens/time are reserved fields. */
const sensorSample = (u: number, v: number) => ({
  film: { u, v },
  lens: { u: 0.5, v: 0.5 },
  time: 0,
});

// The 2×3 rectangle in the z = 0 plane, wound so the front normal is +z:
// both triangles have area 3, so A = 6 and the selector splits at s = 1/2.
const v0: Point = { x: 0, y: 0, z: 0 };
const v1: Point = { x: 2, y: 0, z: 0 };
const v2: Point = { x: 2, y: 3, z: 0 };
const v3: Point = { x: 0, y: 3, z: 0 };
const rect = quadPositions(v0, v1, v2, v3);

describe('quad carrier — the position measure (uniform by area)', () => {
  it('is a probability measure with a single smooth part of density 1/A', () => {
    expect(rect.total).toBeCloseTo(1, 12);
    expect(rect.atoms).toHaveLength(0);
    expect(rect.curves).toHaveLength(0);
    // The foreign-point question a hit on the quad asks (MIS vs NEE): 1/A.
    expect(rect.density(rect.sample(0, [0.5, 0.5]).point)).toBeCloseTo(1 / 6, 12);
  });

  it('maps (u=0.25, v=0.5) to the hand-derived first-triangle point (2, 1.5, 0)', () => {
    // u < s selects triangle (v0,v1,v2); rescaled a = 0.5, b = 0.5 (no fold):
    // p = a·(v1−v0) + b·(v2−v0) + v0 = (1,0,0) + (1,1.5,0) = (2, 1.5, 0).
    const s = rect.sample(0, [0.25, 0.5]);
    expect(s.component).toBe('smooth');
    expect(s.point.position.x).toBeCloseTo(2, 12);
    expect(s.point.position.y).toBeCloseTo(1.5, 12);
    expect(s.point.position.z).toBeCloseTo(0, 12);
    expect(s.pdf).toBeCloseTo(1 / 6, 12);
  });

  it('maps (u=0.75, v=0.75) through the fold to the second-triangle point (1, 2.25, 0)', () => {
    // u ≥ s selects (v0,v2,v3); rescaled a = 0.5, b = 0.75 folds (a+b > 1) to
    // a = 0.5, b = 0.25: p = 0.5·(2,3,0) + 0.25·(0,3,0) = (1, 2.25, 0).
    const s = rect.sample(0, [0.75, 0.75]);
    expect(s.point.position.x).toBeCloseTo(1, 12);
    expect(s.point.position.y).toBeCloseTo(2.25, 12);
    expect(s.point.position.z).toBeCloseTo(0, 12);
  });

  it('states its facts once: unit outward normal based at the point, honest error bound', () => {
    const s = rect.sample(0, [0.6, 0.3]);
    const n = s.point.normal!;
    expect(n.base).toBe(s.point.position);
    expect(unit(n.dir)).toBeCloseTo(1, 12);
    expect(n.dir.z).toBeCloseTo(1, 12); // winding-defined front is +z
    expect(s.point.positionError).toBe(ANALYTIC_POSITION_ERROR);
  });
});

describe('point carrier — the atom position measure', () => {
  const p: Point = { x: 1, y: 2, z: 3 };
  const atom = pointPositions(p);

  it('is a probability measure that is purely one atom — delta, no density', () => {
    expect(atom.total).toBeCloseTo(1, 12);
    expect(atom.atoms).toHaveLength(1);
    expect(atom.density(atom.atoms[0]!.point)).toBeNull(); // delta ⇔ no AC part
  });

  it('every draw is the categorical outcome: the point itself, pdf null, certainty', () => {
    const s = atom.sample(0.7, []);
    expect(s.component).toBe('atom');
    expect(s.pdf).toBeNull();
    expect(s.selectProb).toBe(1);
    expect(s.point.position).toBe(p);
  });

  it('has no normal (honest absence) and a zero error bound (nothing to displace off)', () => {
    const at = atom.sample(0.2, []).point;
    expect(at.normal).toBeNull();
    expect(at.positionError).toEqual({ relative: 0, absolute: 0 });
  });
});

describe('area light — the one-sided Lambertian emitter', () => {
  const Le = 5;
  const light = areaLight(rect, new ConstantSpectrum(Le));

  it('emits L_e on the front face and is dark behind', () => {
    const at = rect.sample(0, [0.5, 0.5]).point;
    const n = at.normal!.dir;
    const front: Tangent = { base: at.position, dir: n };
    const back: Tangent = { base: at.position, dir: { x: -n.x, y: -n.y, z: -n.z } };
    expect(light.emitted(at, front, λ)[0]).toBeCloseTo(Le, 12);
    expect(light.emitted(at, back, λ)[0]).toBe(0);
  });

  it('samples emission rays: based at the spot, unit, leaving the front, pdf cosθ/π', () => {
    const at = rect.sample(0, [0.5, 0.5]).point;
    const s = light.direction(at, λ).sample(0.5, [0.4, 0.7]);
    expect(s.component).toBe('smooth');
    const ray = s.point;
    expect(ray.base).toBe(at.position);
    expect(unit(ray.dir)).toBeCloseTo(1, 12);
    const cos = dot(ray.dir, at.normal!.dir);
    expect(cos).toBeGreaterThan(0);
    expect(s.pdf).toBeCloseTo(cos / Math.PI, 12);
  });

  it('a full emission draw estimates total power π·A·L_e exactly, every sample', () => {
    // L_e·cosθ / (p_A · p_ω) = L_e·cosθ / ((1/A)(cosθ/π)) = π·A·L_e — the
    // closed form design/09 derived for the diffuse quad, here a per-sample
    // identity because both samplers importance-sample their factors exactly.
    const p = rect.sample(0, [0.3, 0.9]);
    const at = p.point;
    const d = light.direction(at, λ).sample(0.2, [0.6, 0.1]);
    const cos = dot(d.point.dir, at.normal!.dir);
    const estimate = (light.emitted(at, d.point, λ)[0] * cos) / (p.pdf! * d.pdf!);
    expect(estimate).toBeCloseTo(Math.PI * 6 * Le, 9);
  });

  it('refuses a normal-less carrier loudly (a construction error, not a silent zero)', () => {
    const wrong = areaLight(pointPositions({ x: 0, y: 0, z: 0 }), new ConstantSpectrum(1));
    const at = wrong.position().sample(0.5, []).point;
    expect(() => wrong.direction(at, λ)).toThrow(/surface carrier/);
  });
});

describe('point light — the atom-position emitter', () => {
  const p: Point = { x: 1, y: 2, z: 3 };
  const I = 5;
  const light = pointLight(p, new ConstantSpectrum(I));

  it('its position is the atom draw: certain, categorical, at the point', () => {
    const s = light.position().sample(0.4, []);
    expect(s.component).toBe('atom');
    expect(s.pdf).toBeNull();
    expect(s.selectProb).toBe(1);
    expect(s.point.position).toBe(p);
  });

  it('samples the hand-derived uniform-sphere ray: u=0.2 → z=0.6, r=0.8, φ=2π·0.6', () => {
    const s = light.direction(light.position().sample(0, []).point, λ).sample(0.5, [0.2, 0.6]);
    const ray = s.point;
    expect(ray.base).toBe(p);
    expect(unit(ray.dir)).toBeCloseTo(1, 12);
    expect(ray.dir.z).toBeCloseTo(0.6, 12); // z = 1 − 2u
    expect(ray.dir.x).toBeCloseTo(0.8 * Math.cos(1.2 * Math.PI), 12);
    expect(ray.dir.y).toBeCloseTo(0.8 * Math.sin(1.2 * Math.PI), 12);
    expect(s.pdf).toBeCloseTo(1 / (4 * Math.PI), 12);
  });

  it('is isotropic: the same intensity in every direction — there is no back side', () => {
    const at = light.position().sample(0, []).point;
    const upWard: Tangent = { base: p, dir: { x: 0, y: 0, z: 1 } };
    const downWard: Tangent = { base: p, dir: { x: 0, y: 0, z: -1 } };
    expect(light.emitted(at, upWard, λ)[0]).toBeCloseTo(I, 12);
    expect(light.emitted(at, downWard, λ)[0]).toBeCloseTo(I, 12);
  });

  it('a full emission draw estimates total power 4π·I exactly, every sample', () => {
    // Position is certain (selectProb 1, no pdf — the delta is categorical);
    // direction pdf is 1/(4π): I/(1/4π) = 4π·I, the point-light power law.
    const at = light.position().sample(0.9, []).point;
    const d = light.direction(at, λ).sample(0.1, [0.7, 0.3]);
    const estimate = light.emitted(at, d.point, λ)[0] / d.pdf!;
    expect(estimate).toBeCloseTo(4 * Math.PI * I, 9);
  });
});

describe('pinhole — the census sensor', () => {
  const fl = 2;
  const filmWidth = 1;
  const filmHeight = 0.5;
  const cam = pinhole(
    {
      position: { x: 0, y: 0, z: 0 },
      forward: { x: 0, y: 0, z: 1 },
      up: { x: 0, y: 1, z: 0 },
      focalLength: fl,
      filmWidth,
      filmHeight,
    },
    euclidean,
  );

  it('the film center looks along forward', () => {
    const ray = cam.sampleRay(sensorSample(0.5, 0.5));
    expect(ray.dir.x).toBeCloseTo(0, 12);
    expect(ray.dir.y).toBeCloseTo(0, 12);
    expect(ray.dir.z).toBeCloseTo(1, 12);
  });

  it('the film edge maps to the hand-derived direction (0.5, 0, 2)/|·|', () => {
    const ray = cam.sampleRay(sensorSample(1, 0.5));
    const len = Math.hypot(0.5, 0, 2);
    expect(ray.dir.x).toBeCloseTo(0.5 / len, 12);
    expect(ray.dir.z).toBeCloseTo(2 / len, 12);
  });

  it('a point on the axis connects to the film center with W_e = fl²/A_film', () => {
    const conns = cam.connect({ x: 0, y: 0, z: 4 });
    expect(conns).toHaveLength(1);
    const c = conns[0]!;
    expect(c.film.u).toBeCloseTo(0.5, 12);
    expect(c.film.v).toBeCloseTo(0.5, 12);
    // cosθ = 1 on the axis: W_e = fl²/A_film = 4 / 0.5 = 8.
    expect(c.importance).toBeCloseTo(8, 12);
    expect(c.connection.spreading).toBeCloseTo(16, 12); // |b−a|² = 4²
  });

  it('connect inverts sampleRay: the round trip recovers the film point', () => {
    const film = { u: 0.3, v: 0.8 };
    const ray = cam.sampleRay(sensorSample(film.u, film.v));
    const t = 5;
    const p: Point = {
      x: ray.base.x + t * ray.dir.x,
      y: ray.base.y + t * ray.dir.y,
      z: ray.base.z + t * ray.dir.z,
    };
    const conns = cam.connect(p);
    expect(conns).toHaveLength(1);
    expect(conns[0]!.film.u).toBeCloseTo(film.u, 10);
    expect(conns[0]!.film.v).toBeCloseTo(film.v, 10);
    // And the importance matches its formula at this angle: cosθ = ray·forward.
    const cos = ray.dir.z;
    expect(conns[0]!.importance).toBeCloseTo((fl * fl) / (filmWidth * filmHeight * cos ** 3), 10);
  });

  it('abstains honestly: behind the sensor and off the film both yield no connection', () => {
    expect(cam.connect({ x: 0, y: 0, z: -4 })).toHaveLength(0); // behind
    expect(cam.connect({ x: 10, y: 0, z: 4 })).toHaveLength(0); // outside the view
  });
});
