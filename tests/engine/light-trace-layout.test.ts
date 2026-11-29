import { describe, expect, it } from 'vitest';
import {
  LIGHT_TRACE_HEADER_VEC4S,
  LIGHT_CONN_INVALID,
  decodeLightTrace,
  poisonLightTraceData,
} from '../../src/engine/light-trace-layout';

describe('light trace connection presence', () => {
  it.each([false, true])(
    'distinguishes an unwritten connection from an invalid attempt (%s)',
    (attempted) => {
      const words = poisonLightTraceData(1);
      const floats = new Float32Array(words.buffer);
      // Written header, with the emitter's own invalid camera connection.
      floats.fill(0, 0, LIGHT_TRACE_HEADER_VEC4S * 4);
      words[7] = 1;
      const base = LIGHT_TRACE_HEADER_VEC4S * 4;
      // One reached vertex. Its final extension was not sampled (depth cap).
      floats.set([1, 0, 0, 0], base);
      words[base + 3] = 1; // LIGHT_TRACE_HIT
      floats.set([0, 0, 0, 0, 0, 0, 1, 0], base + 4);
      if (attempted) {
        floats.fill(0, base + 12, base + 24);
        words[base + 12] = LIGHT_CONN_INVALID;
      }
      const record = decodeLightTrace(floats, {
        key: { pixelX: 0, pixelY: 0, sampleIndex: 0, seed: 0 },
        width: 1,
        maxDepth: 1,
      });
      expect(record.vertices).toHaveLength(1);
      expect(record.connections.map((c) => c.kind === 'camera' && [c.fromVertex, c.valid])).toEqual(
        attempted
          ? [
              [-1, false],
              [0, false],
            ]
          : [[-1, false]],
      );
    },
  );
});
