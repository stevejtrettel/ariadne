// The endpoints module's mirror-test manifest (design/06). Tolerance twins:
// pinhole raygen (the Cornell camera and a rotated one), and quad-area
// sampling over the Cornell light plus an irregular quad whose unequal
// triangle areas exercise the selection branch. Unit samples within f32
// noise of the triangle-selection boundary are filtered out of the grid —
// CPU (f64) and GPU (f32) legitimately pick different triangles there; that
// is the threshold-divergence phenomenon, deferred to design/06 part 2.

import type { MirrorSuite } from '../probes/harness/parity';
import { pcg4d } from '../sampling';
import { add, cross, length, normalize, scale, sub, vec3 } from '../geometry/vec';
import type { QuadGeometry } from '../geometry/primitives';
import { PinholeCamera } from './camera';
import { sampleQuadArea } from './quad-light';

const IMAGE = 512; // fixed image size baked into the raygen wrapper

// The measured Cornell light (dropped 0.05 as the scene assembles it) and an
// irregular quad with deliberately unequal triangle areas.
const LIGHT: QuadGeometry = {
  kind: 'quad',
  vertices: [
    vec3(343, 548.75, 227),
    vec3(343, 548.75, 332),
    vec3(213, 548.75, 332),
    vec3(213, 548.75, 227),
  ],
};
const IRREGULAR: QuadGeometry = {
  kind: 'quad',
  vertices: [vec3(0, 0, 0), vec3(400, 0, 0), vec3(450, 0, 300), vec3(20, 0, 60)],
};

export function endpointsMirrorSuite(endpointsWgsl: string): MirrorSuite {
  // --- raygen: the Cornell camera and a rotated camera, hashed pixels/jitter.
  const cameras = [
    { position: vec3(278, 273, -800), direction: vec3(0, 0, 1), up: vec3(0, 1, 0) },
    { position: vec3(0, 0, 0), direction: normalize(vec3(0.3, -0.2, 0.93)), up: vec3(0, 1, 0) },
  ].map((spec) => ({
    spec: { ...spec, focalLength: 0.035, filmWidth: 0.025, filmHeight: 0.025 },
  }));

  const rayIn: number[] = [];
  const rayExp: number[] = [];
  for (const { spec } of cameras) {
    const camera = new PinholeCamera(spec);
    // The basis exactly as the constructor derives it (design/06: twins share
    // arithmetic; the kernel receives this precomputed, as R0's host will).
    const forward = normalize(spec.direction);
    const right = normalize(cross(forward, spec.up));
    const upOrtho = cross(right, forward);
    for (let i = 0; i < 500; i++) {
      const [a, b, c, d] = pcg4d(i, 0xca, 0x4242, 0x5151);
      const u = (x: number) => (x >>> 8) / 2 ** 24;
      const px = Math.floor(u(a) * IMAGE);
      const py = Math.floor(u(b) * IMAGE);
      const jitter: [number, number] = [u(c), u(d)];
      rayIn.push(forward.x, forward.y, forward.z, spec.focalLength);
      rayIn.push(right.x, right.y, right.z, spec.filmWidth);
      rayIn.push(upOrtho.x, upOrtho.y, upOrtho.z, spec.filmHeight);
      rayIn.push(px, py, jitter[0], jitter[1]);
      const ray = camera.generateRay(px, py, IMAGE, IMAGE, jitter);
      rayExp.push(ray.direction.x, ray.direction.y, ray.direction.z, 0);
    }
  }

  // --- quad-area sampling, boundary-filtered per the header note.
  const sampleIn: number[] = [];
  const sampleExp: number[] = [];
  for (const quad of [LIGHT, IRREGULAR]) {
    const [v0, v1, v2, v3] = quad.vertices;
    const area1 = 0.5 * length(cross(sub(v1, v0), sub(v2, v0)));
    const area2 = 0.5 * length(cross(sub(v2, v0), sub(v3, v0)));
    const boundary = area1 / (area1 + area2);
    for (let i = 0; i < 800; i++) {
      const [a, b] = pcg4d(i, 0xcb, 0x6161, 0x7171);
      const u1 = (a >>> 8) / 2 ** 24;
      const u2 = (b >>> 8) / 2 ** 24;
      if (Math.abs(u1 - boundary) < 1e-3) continue; // threshold-divergence sliver
      for (const vertex of quad.vertices) sampleIn.push(vertex.x, vertex.y, vertex.z, 0);
      sampleIn.push(u1, u2, 0, 0);
      const truth = sampleQuadArea(quad, [u1, u2]);
      sampleExp.push(truth.point.x, truth.point.y, truth.point.z, truth.pdfArea);
      sampleExp.push(truth.normal.x, truth.normal.y, truth.normal.z, 0);
    }
  }

  // --- camera connect (design/09 decision 4): scene points from generateRay
  // roundtrips at varied depths — jitter clamped to [0.1, 0.9] so film points
  // stay away from pixel-bin boundaries (the binning floor is a threshold
  // decision; CPU f64 and GPU f32 legitimately bin differently within f32
  // noise of a boundary) — plus deliberate invalid points (behind the
  // camera, far off-axis), which both sides must report as zeros.
  const connectIn: number[] = [];
  const connectExp: number[] = [];
  const pushConnect = (
    camera: PinholeCamera,
    spec: (typeof cameras)[number]['spec'],
    basis: {
      forward: ReturnType<typeof vec3>;
      right: ReturnType<typeof vec3>;
      up: ReturnType<typeof vec3>;
    },
    point: ReturnType<typeof vec3>,
  ): void => {
    connectIn.push(spec.position.x, spec.position.y, spec.position.z, spec.focalLength);
    connectIn.push(basis.forward.x, basis.forward.y, basis.forward.z, spec.filmWidth);
    connectIn.push(basis.right.x, basis.right.y, basis.right.z, spec.filmHeight);
    connectIn.push(basis.up.x, basis.up.y, basis.up.z, 0);
    connectIn.push(point.x, point.y, point.z, 0);
    const truth = camera.connect(point, IMAGE, IMAGE);
    if (truth === null) {
      connectExp.push(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    } else {
      connectExp.push(1, truth.pixelX, truth.pixelY, truth.distance);
      connectExp.push(truth.toCamera.x, truth.toCamera.y, truth.toCamera.z, truth.cosTheta);
      connectExp.push(truth.importance, truth.filmX, truth.filmY, 0);
    }
  };
  for (const { spec } of cameras) {
    const camera = new PinholeCamera(spec);
    const forward = normalize(spec.direction);
    const right = normalize(cross(forward, spec.up));
    const upOrtho = cross(right, forward);
    const basis = { forward, right, up: upOrtho };
    for (let i = 0; i < 400; i++) {
      const [a, b, c, d] = pcg4d(i, 0xcc, 0x8181, 0x9191);
      const u = (x: number) => (x >>> 8) / 2 ** 24;
      const px = Math.floor(u(a) * IMAGE);
      const py = Math.floor(u(b) * IMAGE);
      const jitter: [number, number] = [0.1 + 0.8 * u(c), 0.1 + 0.8 * u(d)];
      const tDist = 50 + 900 * u(pcg4d(i, 0xcd, 0x11, 0x22)[0]!);
      const ray = camera.generateRay(px, py, IMAGE, IMAGE, jitter);
      pushConnect(camera, spec, basis, add(ray.origin, scale(ray.direction, tDist)));
    }
    // Invalid: behind the pinhole, and ahead but far outside the film.
    pushConnect(camera, spec, basis, add(spec.position, scale(forward, -10)));
    pushConnect(camera, spec, basis, add(add(spec.position, scale(right, 1000)), forward));
  }

  return {
    id: 'PAR-endpoints',
    library: [endpointsWgsl],
    cases: [
      {
        name: `pinhole_ray_direction (${IMAGE}×${IMAGE}, two cameras)`,
        tier: 'relative',
        tolerance: 1e-5,
        inputStride: 4,
        wgslApply: `
fn apply(in_base: u32, out_base: u32) {
  let f = parity_in[in_base];
  let r = parity_in[in_base + 1u];
  let u = parity_in[in_base + 2u];
  let p = parity_in[in_base + 3u];
  parity_out[out_base] = vec4f(pinhole_ray_direction(
    f.xyz, r.xyz, u.xyz, f.w, r.w, u.w,
    p.x, p.y, ${IMAGE}.0, ${IMAGE}.0, p.z, p.w), 0.0);
}`,
        inputs: new Float32Array(rayIn),
        expected: new Float64Array(rayExp),
      },
      {
        name: 'sample_quad_area (Cornell light + irregular quad)',
        tier: 'relative',
        tolerance: 1e-5,
        inputStride: 5,
        outputStride: 2,
        wgslApply: `
fn apply(in_base: u32, out_base: u32) {
  let u = parity_in[in_base + 4u];
  let s = sample_quad_area(
    parity_in[in_base].xyz, parity_in[in_base + 1u].xyz,
    parity_in[in_base + 2u].xyz, parity_in[in_base + 3u].xyz, u.x, u.y);
  parity_out[out_base] = vec4f(s.point, s.pdf_area);
  parity_out[out_base + 1u] = vec4f(s.normal, 0.0);
}`,
        inputs: new Float32Array(sampleIn),
        expected: new Float64Array(sampleExp),
      },
      {
        // Tolerance loosened from the 1e-5 of the other endpoint twins: the
        // *continuous* film coordinates (film_x/film_y) carry the raster
        // projection's f32 arithmetic error — up to ~2.8e-5 relative on the
        // grid's distant, grazing points (measured) — which the pixel *floor*
        // hides for pixel_x/pixel_y. A genuine pixel-bin fork (a 1-pixel
        // disagreement, ~1e-2 relative) still fails this gate; only the
        // sub-pixel film-coordinate divergence is absorbed. This IS the
        // threshold-divergence phenomenon the light microscope dissects
        // (design/07 amendment); the grid clamps jitter to [0.1, 0.9] so no
        // boundary bin-fork sits in the parity set itself.
        name: 'camera_connect (roundtrips + invalid points, two cameras)',
        tier: 'relative',
        tolerance: 1e-4,
        inputStride: 5,
        outputStride: 3,
        wgslApply: `
fn apply(in_base: u32, out_base: u32) {
  let p0 = parity_in[in_base];
  let p1 = parity_in[in_base + 1u];
  let p2 = parity_in[in_base + 2u];
  let p3 = parity_in[in_base + 3u];
  let p4 = parity_in[in_base + 4u];
  let c = camera_connect(
    p0.xyz, p1.xyz, p2.xyz, p3.xyz, p0.w, p1.w, p2.w,
    p4.xyz, ${IMAGE}.0, ${IMAGE}.0);
  parity_out[out_base] = vec4f(f32(c.valid), f32(c.pixel_x), f32(c.pixel_y), c.distance);
  parity_out[out_base + 1u] = vec4f(c.to_camera, c.cos_theta);
  parity_out[out_base + 2u] = vec4f(c.importance, c.film_x, c.film_y, 0.0);
}`,
        inputs: new Float32Array(connectIn),
        expected: new Float64Array(connectExp),
      },
    ],
  };
}
