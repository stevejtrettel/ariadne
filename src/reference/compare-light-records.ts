// The light fork protocol (design/07 amendment): compare two light-family
// PathRecords of the same slot identity. A sibling of compare-transcripts.ts,
// not a generalization of it — full occupant-blind unification is deferred to
// the accretion audit (the amendment's decision 3). Shares ulpDiff32, the
// Reporter, and the measured scales from the camera comparator.
//
// The light walk distinguishes two failure modes:
//   - WALK FORKS terminate comparison (as the camera protocol does):
//     intersection (hit/miss, prim, triangle), event kind/lobe, roulette
//     survival. Two structurally different walks are different objects.
//   - CONNECTION ANOMALIES are recorded and comparison CONTINUES: a camera
//     splat is a side-effect of the walk, not part of its future. A bin fork
//     (the splat floors to different pixels across the f32/f64 bridge), a
//     visibility flip, or a validity flip changes the deposited image, never
//     the walk — so they are collected, not stopped on.

import type { CameraConnectionRecord, PathRecord, VertexRecord } from './path-data';
import {
  Reporter,
  SCALE_PDF,
  SCALE_POSITION,
  SCALE_VALUE,
  ulpDiff32,
  type FieldDiff,
  type Fork,
} from './compare-transcripts';

export type ConnectionAnomalyKind = 'bin' | 'visibility' | 'validity' | 'presence';

export interface ConnectionAnomaly {
  readonly kind: ConnectionAnomalyKind;
  /** The subpath vertex the connection leaves from; −1 = the emission vertex. */
  readonly vertex: number;
  readonly comparands: Readonly<Record<string, number | string | boolean | null>>;
  readonly description: string;
}

export interface LightForkReport {
  /** The first structural divergence of the walk, or null if the walks agree. */
  readonly walkFork: Fork | null;
  /** Every camera-connection disagreement, in walk order (does not stop the
   * comparison). */
  readonly connectionAnomalies: readonly ConnectionAnomaly[];
  readonly diffs: readonly FieldDiff[];
  readonly maxRelByField: Readonly<Record<string, number>>;
  readonly comparedVertices: number;
  readonly notes: readonly string[];
}

function fork(
  kind: Fork['kind'],
  bounce: number,
  comparands: Record<string, number | string | null>,
  ulpGap: number | null,
  description: string,
): Fork {
  return { kind, bounce, comparands, ulpGap, description };
}

/** Index a record's camera connections by their originating vertex (−1 =
 * emission). Light paths have exactly one camera connection per vertex. */
function cameraConnectionsByVertex(r: PathRecord): Map<number, CameraConnectionRecord> {
  const map = new Map<number, CameraConnectionRecord>();
  for (const c of r.connections) {
    if (c.kind === 'camera') map.set(c.fromVertex, c);
  }
  return map;
}

/** Compare one vertex's camera connection across the two sides. Returns the
 * anomaly if they disagree (validity, then bin, then visibility — the order
 * in which the splat is decided), else null. Never a walk fork. */
function compareCameraConnection(
  vertex: number,
  a: CameraConnectionRecord | undefined,
  b: CameraConnectionRecord | undefined,
): ConnectionAnomaly | null {
  if (!a || !b) {
    if (!a && !b) return null;
    return {
      kind: 'presence',
      vertex,
      comparands: { aRecorded: a !== undefined, bRecorded: b !== undefined },
      description: `camera connection recorded only on side ${a ? 'a' : 'b'} at vertex ${vertex}`,
    };
  }
  if (a.valid !== b.valid) {
    return {
      kind: 'validity',
      vertex,
      comparands: {
        aValid: a.valid,
        bValid: b.valid,
        aFilmX: a.filmX,
        aFilmY: a.filmY,
        bFilmX: b.filmX,
        bFilmY: b.filmY,
      },
      description: `validity flip at vertex ${vertex}: the splat projects in-frame on only one side (a ${a.valid}, b ${b.valid}) — a film-edge threshold divergence`,
    };
  }
  if (!a.valid) return null; // both projected out of frame — agree
  if (a.pixelX !== b.pixelX || a.pixelY !== b.pixelY) {
    const frac = (v: number): number => {
      const f = v - Math.floor(v);
      return Math.min(f, 1 - f);
    };
    return {
      kind: 'bin',
      vertex,
      comparands: {
        aPixelX: a.pixelX,
        aPixelY: a.pixelY,
        bPixelX: b.pixelX,
        bPixelY: b.pixelY,
        aFilmX: a.filmX,
        aFilmY: a.filmY,
        bFilmX: b.filmX,
        bFilmY: b.filmY,
        boundaryDist: Math.min(frac(a.filmX), frac(a.filmY), frac(b.filmX), frac(b.filmY)),
        ulpGapFilmX: ulpDiff32(a.filmX, b.filmX),
        ulpGapFilmY: ulpDiff32(a.filmY, b.filmY),
        aDeposited: a.contribution !== null,
        bDeposited: b.contribution !== null,
      },
      description:
        `bin fork at vertex ${vertex}: the splat floors to (${a.pixelX},${a.pixelY}) on a and ` +
        `(${b.pixelX},${b.pixelY}) on b — film point a (${a.filmX}, ${a.filmY}) vs b (${b.filmX}, ${b.filmY})`,
    };
  }
  if (a.occluded !== b.occluded) {
    return {
      kind: 'visibility',
      vertex,
      comparands: {
        aOccluded: a.occluded,
        bOccluded: b.occluded,
        pixelX: a.pixelX,
        pixelY: a.pixelY,
      },
      description: `visibility flip at vertex ${vertex}: the camera ray is occluded on only one side (a ${String(a.occluded)}, b ${String(b.occluded)})`,
    };
  }
  return null;
}

/** Compare the vertices' walk decisions in order (intersection → event →
 * roulette), returning the first walk fork or null. Field diffs accumulate in
 * `r`. Camera connections are handled by the caller (they are not walk
 * decisions). */
function compareVertexWalk(
  va: VertexRecord,
  vb: VertexRecord,
  i: number,
  r: Reporter,
  maxDepth: number | undefined,
): Fork | null {
  // --- Intersection comparand.
  if ((va.hit === null) !== (vb.hit === null)) {
    const hit = (va.hit ?? vb.hit)!;
    return fork(
      'intersection',
      i,
      {
        aResult: va.hit ? `hit prim ${va.hit.prim}` : 'miss',
        bResult: vb.hit ? `hit prim ${vb.hit.prim}` : 'miss',
        prim: hit.prim,
        t: hit.t,
      },
      null,
      `hit/miss fork at vertex ${i}: side ${va.hit ? 'a' : 'b'} hits prim ${hit.prim}, the other escapes`,
    );
  }
  if (va.hit === null || vb.hit === null) return null; // both escaped — agree
  if (va.hit.prim !== vb.hit.prim) {
    return fork(
      'intersection',
      i,
      { aPrim: va.hit.prim, aT: va.hit.t, bPrim: vb.hit.prim, bT: vb.hit.t },
      ulpDiff32(va.hit.t, vb.hit.t),
      `intersection fork at vertex ${i}: a hits prim ${va.hit.prim}, b hits prim ${vb.hit.prim}`,
    );
  }
  r.field(i, 'hit.t', va.hit.t, vb.hit.t, SCALE_POSITION);
  r.vec(i, 'hit.position', va.hit.position, vb.hit.position, SCALE_POSITION);
  r.vec(i, 'hit.normal', va.hit.normal, vb.hit.normal, SCALE_POSITION);
  if (va.hit.secondTriangle !== vb.hit.secondTriangle) {
    return fork(
      'intersection',
      i,
      {
        prim: va.hit.prim,
        aTriangle: va.hit.secondTriangle ? 1 : 0,
        bTriangle: vb.hit.secondTriangle ? 1 : 0,
      },
      ulpDiff32(va.hit.t, vb.hit.t),
      `triangle fork on quad ${va.hit.prim} at vertex ${i}: sides hit different halves`,
    );
  }

  // --- Extension event (skipped at the depth limit: the wavefront light
  // kernel stops before sampling an extension the wave could never trace).
  const finalVertex = maxDepth !== undefined && i === maxDepth - 1;
  if (finalVertex) {
    if ((va.event === null) !== (vb.event === null)) {
      r.notes.push(
        `vertex ${i} (depth limit): extension sampled only on side ${va.event ? 'a' : 'b'} — expected engine semantics`,
      );
    }
    return null;
  }
  if ((va.event === null) !== (vb.event === null)) {
    return fork(
      'survival',
      i,
      { aEvent: va.event?.kind ?? 'none', bEvent: vb.event?.kind ?? 'none' },
      null,
      `extension exists only on side ${va.event ? 'a' : 'b'} at vertex ${i}`,
    );
  }
  if (va.event === null || vb.event === null) return null;
  if (va.event.kind === 'absorbed' || vb.event.kind === 'absorbed') {
    if (va.event.kind !== vb.event.kind) {
      return fork(
        'survival',
        i,
        { aEvent: va.event.kind, bEvent: vb.event.kind },
        null,
        `survival fork at vertex ${i}: side ${va.event.kind === 'absorbed' ? 'a' : 'b'} absorbed, the other continued`,
      );
    }
    return null;
  }
  if (va.event.kind !== vb.event.kind) {
    return fork(
      'lobe',
      i,
      { aEvent: va.event.kind, bEvent: vb.event.kind },
      null,
      `event-kind fork at vertex ${i}: a ${va.event.kind}, b ${vb.event.kind}`,
    );
  }
  if (va.event.kind === 'delta' && vb.event.kind === 'delta') {
    if (va.event.lobe !== vb.event.lobe) {
      const uLobe = va.event.uLobe ?? vb.event.uLobe;
      return fork(
        'lobe',
        i,
        {
          uLobe: uLobe ?? null,
          aLobe: va.event.lobe,
          aFresnelF: va.event.fresnelF,
          bLobe: vb.event.lobe,
          bFresnelF: vb.event.fresnelF,
        },
        va.event.fresnelF !== null && vb.event.fresnelF !== null
          ? ulpDiff32(va.event.fresnelF, vb.event.fresnelF)
          : null,
        `lobe fork at vertex ${i}: u=${String(uLobe)} chose ${va.event.lobe} on a and ${vb.event.lobe} on b`,
      );
    }
    r.vec(i, 'event.wi', va.event.wi, vb.event.wi, SCALE_POSITION);
    if (va.event.fresnelF !== null && vb.event.fresnelF !== null) {
      r.field(i, 'event.fresnelF', va.event.fresnelF, vb.event.fresnelF, SCALE_PDF);
    }
  } else if (va.event.kind === 'continuous' && vb.event.kind === 'continuous') {
    r.vec(i, 'event.wi', va.event.wi, vb.event.wi, SCALE_POSITION);
    r.field(i, 'event.pdfSolidAngle', va.event.pdfSolidAngle, vb.event.pdfSolidAngle, SCALE_PDF);
  }
  if (va.throughputAfter && vb.throughputAfter) {
    r.spectral(i, 'throughputAfter', va.throughputAfter, vb.throughputAfter, SCALE_VALUE);
  }

  // --- Roulette comparand.
  if ((va.roulette === null) !== (vb.roulette === null)) {
    return fork(
      'roulette',
      i,
      { aRan: va.roulette !== null ? 1 : 0, bRan: vb.roulette !== null ? 1 : 0 },
      null,
      `roulette ran only on side ${va.roulette ? 'a' : 'b'} at vertex ${i}`,
    );
  }
  if (va.roulette && vb.roulette) {
    if (va.roulette.survived !== vb.roulette.survived) {
      return fork(
        'roulette',
        i,
        {
          u: va.roulette.u,
          aQ: va.roulette.q,
          bQ: vb.roulette.q,
          aSurvived: va.roulette.survived ? 1 : 0,
          bSurvived: vb.roulette.survived ? 1 : 0,
        },
        ulpDiff32(va.roulette.q, vb.roulette.q),
        `roulette fork at vertex ${i}: u=${va.roulette.u} vs q_a=${va.roulette.q}, q_b=${vb.roulette.q}`,
      );
    }
    r.field(i, 'roulette.q', va.roulette.q, vb.roulette.q, SCALE_VALUE);
  }
  return null;
}

export interface LightCompareOptions {
  readonly maxDepth?: number;
}

/** Compare two light records of the same slot identity. Walk forks stop the
 * walk comparison; connection anomalies are collected across the whole walk
 * (including vertices past a walk fork are NOT compared — the connections of
 * unwalked vertices are undefined). */
export function compareLightRecords(
  a: PathRecord,
  b: PathRecord,
  options: LightCompareOptions = {},
): LightForkReport {
  const r = new Reporter();
  const anomalies: ConnectionAnomaly[] = [];

  r.spectral(-1, 'lambdas', a.lambdas, b.lambdas, SCALE_PDF);
  r.field(-1, 'pdfSum', a.pdfSum, b.pdfSum, SCALE_PDF);

  // --- Emission endpoint (both light-family; same axes ⇒ near-identical).
  if (a.endpoint.kind === 'light' && b.endpoint.kind === 'light') {
    r.vec(-1, 'emission.point', a.endpoint.emissionPoint, b.endpoint.emissionPoint, SCALE_POSITION);
    r.vec(
      -1,
      'emission.normal',
      a.endpoint.emissionNormal,
      b.endpoint.emissionNormal,
      SCALE_POSITION,
    );
    r.vec(
      -1,
      'emission.direction',
      a.endpoint.emissionDirection,
      b.endpoint.emissionDirection,
      SCALE_POSITION,
    );
    r.field(-1, 'emission.pdfArea', a.endpoint.pdfArea, b.endpoint.pdfArea, SCALE_PDF);
  } else {
    r.notes.push('one side is not a light-family record — comparing anyway');
  }

  const connA = cameraConnectionsByVertex(a);
  const connB = cameraConnectionsByVertex(b);

  // The emission vertex's own connection (splat₀).
  const emissionAnomaly = compareCameraConnection(-1, connA.get(-1), connB.get(-1));
  if (emissionAnomaly) anomalies.push(emissionAnomaly);

  const vertexCount = Math.max(a.vertices.length, b.vertices.length);
  let compared = 0;
  let walkFork: Fork | null = null;
  for (let i = 0; i < vertexCount && walkFork === null; i++) {
    const va = a.vertices[i];
    const vb = b.vertices[i];
    if (!va || !vb) {
      walkFork = fork(
        'survival',
        i,
        { aTerminal: a.terminal, bTerminal: b.terminal },
        null,
        `side ${va ? 'b' : 'a'} has no vertex ${i} — walk lengths differ without a recorded cause`,
      );
      break;
    }
    compared++;
    // The camera connection is a side-effect — compare it, keep walking.
    const anomaly = compareCameraConnection(i, connA.get(i), connB.get(i));
    if (anomaly) anomalies.push(anomaly);
    walkFork = compareVertexWalk(va, vb, i, r, options.maxDepth);
  }

  if (walkFork === null && a.terminal !== b.terminal) {
    const lastVertex = vertexCount - 1;
    if (options.maxDepth !== undefined && lastVertex === options.maxDepth - 1) {
      r.notes.push(
        `terminal kinds differ at the depth limit (a: ${a.terminal}, b: ${b.terminal}) — expected engine semantics`,
      );
    } else {
      walkFork = fork(
        'survival',
        lastVertex,
        { aTerminal: a.terminal, bTerminal: b.terminal },
        null,
        `light paths ended for different reasons: a ${a.terminal}, b ${b.terminal}`,
      );
    }
  }

  return {
    walkFork,
    connectionAnomalies: anomalies,
    diffs: r.diffs,
    maxRelByField: r.maxRelByField,
    comparedVertices: compared,
    notes: r.notes,
  };
}
