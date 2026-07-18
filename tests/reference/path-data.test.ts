// The path-record vocabulary (design/07 amendment): the camera-transcript
// converter is lossless, the geometry view is well-formed, the light producer
// records a faithful light-family record (its connection contributions sum to
// the deposited film), and the light fork protocol distinguishes walk forks
// from connection anomalies.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PinholeCamera } from '../../src/endpoints';
import {
  parseCieCsv,
  xyzContribution,
  wavelengthPdfSum,
  uniformDistribution,
} from '../../src/spectral';
import {
  Film,
  buildCornellBox,
  compareLightRecords,
  findSplattingSlots,
  fromCameraTranscript,
  geometryView,
  renderLightSlot,
  transcribeLightSlot,
  transcribeSample,
  type CameraConnectionRecord,
  type PathRecord,
} from '../../src/reference';

const data = {
  geometryJson: readFileSync('data/cornell-box/geometry.json', 'utf8'),
  reflectanceCsv: readFileSync('data/cornell-box/reflectance.csv', 'utf8'),
  lightEmissionCsv: readFileSync('data/cornell-box/light-emission.csv', 'utf8'),
  cameraJson: readFileSync('data/cornell-box/camera.json', 'utf8'),
};
const observer = parseCieCsv(readFileSync('data/cie/CIE_xyz_1931_2deg.csv', 'utf8'));

describe('path-data — camera transcript converter', () => {
  it('is lossless: vertices, connections, radiance preserved', () => {
    const { scene, camera: spec } = buildCornellBox(data);
    const camera = new PinholeCamera(spec);
    const options = { width: 32, height: 32, maxDepth: 6, seed: 5 };
    const t = transcribeSample(scene, camera, observer, 16, 20, 0, options);
    const r = fromCameraTranscript(t);
    expect(r.identity.family).toBe('camera');
    expect(r.vertices).toHaveLength(t.bounces.length);
    // Every emissive + nee sub-record becomes a connection.
    const emissiveCount = t.bounces.filter((b) => b.emissive).length;
    const neeCount = t.bounces.filter((b) => b.nee).length;
    expect(r.connections.filter((c) => c.kind === 'emissive-hit')).toHaveLength(emissiveCount);
    expect(r.connections.filter((c) => c.kind === 'nee')).toHaveLength(neeCount);
    expect(r.radiance).toEqual(t.radiance);
    expect(r.terminal).toBe(t.terminal);
  });

  it('geometry view: polyline length = hits + 1, one segment per spatial connection', () => {
    const { scene, camera: spec } = buildCornellBox(data);
    const camera = new PinholeCamera(spec);
    const t = transcribeSample(scene, camera, observer, 16, 16, 0, {
      width: 32,
      height: 32,
      maxDepth: 6,
      seed: 5,
    });
    const r = fromCameraTranscript(t);
    const g = geometryView(r);
    const hits = r.vertices.filter((v) => v.hit).length;
    expect(g.walk).toHaveLength(hits + 1);
    const spatial = r.connections.filter((c) => c.kind !== 'emissive-hit').length;
    expect(g.connections).toHaveLength(spatial);
    // The camera origin heads the polyline.
    expect(g.walk[0]).toEqual(t.cameraRay.origin);
  });
});

describe('path-data — light producer', () => {
  const { scene, camera: spec } = buildCornellBox(data, { spheres: false });
  const camera = new PinholeCamera(spec);
  const options = { width: 16, height: 16, maxDepth: 8, seed: 42 };

  it('records a faithful light-family record', () => {
    const r = transcribeLightSlot(scene, camera, observer, 8, 8, 0, options);
    expect(r.identity.family).toBe('light');
    expect(r.endpoint.kind).toBe('light');
    expect(r.vertices.length).toBeGreaterThanOrEqual(1);
    // Every recorded camera connection is well-formed (a failed one is data).
    for (const c of r.connections) {
      expect(c.kind).toBe('camera');
      const cc = c as CameraConnectionRecord;
      if (!cc.valid) expect(cc.contribution).toBeNull();
    }
  });

  it("connection contributions sum to the slot's film deposit", () => {
    // Trace one slot two ways: through the record (transcribe) and through a
    // fresh scratch film, and confirm the record's deposited connections
    // reproduce the film — the record is faithful to the estimator.
    const slotX = 9;
    const slotY = 6;
    const record = transcribeLightSlot(scene, camera, observer, slotX, slotY, 0, options);
    const film = new Film(options.width, options.height);
    // Re-derive the deposits from the record's connections; the record
    // carries pdfSum directly (the same the renderer divides by).
    const ps = record.pdfSum;
    for (const c of record.connections) {
      const cc = c as CameraConnectionRecord;
      if (!cc.contribution) continue;
      const weighted: [number, number, number, number] = [
        cc.contribution[0] / ps,
        cc.contribution[1] / ps,
        cc.contribution[2] / ps,
        cc.contribution[3] / ps,
      ];
      film.deposit(cc.pixelX, cc.pixelY, xyzContribution(observer, record.lambdas, weighted));
    }
    // The ground-truth film from renderLightSlot (what transcribe runs
    // internally) — the record must reproduce it exactly.
    const truth = new Film(options.width, options.height);
    renderLightSlot(scene, camera, observer, truth, slotX, slotY, 0, options);
    for (let py = 0; py < options.height; py++) {
      for (let px = 0; px < options.width; px++) {
        const a = film.pixelXyz(px, py);
        const b = truth.pixelXyz(px, py);
        for (let k = 0; k < 3; k++) expect(a[k]).toBeCloseTo(b[k]!, 9);
      }
    }
    // wavelengthPdfSum is the value the record's pdfSum equals — sanity.
    expect(wavelengthPdfSum(uniformDistribution, 0.5)).toBeGreaterThan(0);
  });
});

describe('compare-light-records — the light fork protocol', () => {
  const { scene, camera: spec } = buildCornellBox(data, { spheres: false });
  const camera = new PinholeCamera(spec);
  const options = { width: 16, height: 16, maxDepth: 8, seed: 42 };

  it('a record compared to itself is clean', () => {
    const r = transcribeLightSlot(scene, camera, observer, 7, 11, 0, options);
    const report = compareLightRecords(r, r, { maxDepth: options.maxDepth });
    expect(report.walkFork).toBeNull();
    expect(report.connectionAnomalies).toHaveLength(0);
  });

  it('a perturbed pixel is one bin anomaly, no walk fork', () => {
    const r = transcribeLightSlot(scene, camera, observer, 7, 11, 0, options);
    // Find a valid depositing camera connection and shift its pixel.
    const idx = r.connections.findIndex(
      (c) => c.kind === 'camera' && c.valid && c.contribution !== null,
    );
    expect(idx).toBeGreaterThanOrEqual(0);
    const original = r.connections[idx] as CameraConnectionRecord;
    const perturbed: PathRecord = {
      ...r,
      connections: r.connections.map((c, i) =>
        i === idx ? { ...original, pixelX: original.pixelX + 1 } : c,
      ),
    };
    const report = compareLightRecords(r, perturbed, { maxDepth: options.maxDepth });
    expect(report.walkFork).toBeNull();
    expect(report.connectionAnomalies).toHaveLength(1);
    expect(report.connectionAnomalies[0]!.kind).toBe('bin');
  });
});

describe('findSplattingSlots', () => {
  it('returns splats near a target, sorted by boundary proximity', () => {
    const { scene, camera: spec } = buildCornellBox(data, { spheres: false });
    const camera = new PinholeCamera(spec);
    const options = { width: 24, height: 24, maxDepth: 6, seed: 42 };
    // The back wall's center pixel receives plenty of light splats.
    const hits = findSplattingSlots(scene, camera, observer, options, 12, 12, 0, 2);
    expect(hits.length).toBeGreaterThan(0);
    for (let i = 1; i < hits.length; i++) {
      expect(hits[i]!.boundaryDist).toBeGreaterThanOrEqual(hits[i - 1]!.boundaryDist);
    }
    // Every hit is within the radius of the target.
    for (const h of hits) {
      expect(Math.abs(h.pixelX - 12)).toBeLessThanOrEqual(2);
      expect(Math.abs(h.pixelY - 12)).toBeLessThanOrEqual(2);
    }
  });
});
