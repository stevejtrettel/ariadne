// The layout utility's contract: TS offsets are the vec4-group arithmetic,
// both emitted WGSL layouts expose identical function signatures, and the
// hybrid emission indexes its chunks densely. (The GPU-side behavioral check
// is experiment 002 — same values through both layouts.)
import { describe, expect, it } from 'vitest';
import {
  PATH_RECORD,
  emitRecordWgsl,
  queueStreamBytes,
  recordByteOffsets,
} from '../../src/engine/record-layout';

describe('engine/record-layout', () => {
  it('computes design/05 byte offsets: 64 B stride, lane addressing', () => {
    const offsets = recordByteOffsets(PATH_RECORD);
    expect(offsets.strideBytes).toBe(64);
    expect(offsets.offsetOf(0, 3)).toBe(12); // prevBsdfPdf
    expect(offsets.offsetOf(1, 3)).toBe(28); // bounceFlags
    expect(offsets.offsetOf(3, 0)).toBe(48); // pixel
    expect(() => offsets.offsetOf(4, 0)).toThrow(RangeError);
  });

  it('emits both layouts with identical public function signatures', () => {
    const aos = emitRecordWgsl(PATH_RECORD, 'aos');
    const hybrid = emitRecordWgsl(PATH_RECORD, 'hybrid');
    for (const snippet of [aos, hybrid]) {
      expect(snippet).toContain('struct PathRecord');
      expect(snippet).toContain('fn queue_load(i: u32) -> PathRecord');
      expect(snippet).toContain('fn queue_append(rec: PathRecord)');
      expect(snippet).toContain('atomicAdd(&queue_out_count, 1u)');
    }
    // AoS binds one data stream per direction; hybrid binds two.
    expect(aos).not.toContain('queue_in_c1');
    expect(hybrid).toContain('queue_in_c1');
    expect(hybrid).toContain('queue_out_c1');
  });

  it('splits hybrid stream sizes by chunk', () => {
    expect(queueStreamBytes(PATH_RECORD, 'aos', 100)).toEqual([6400]);
    expect(queueStreamBytes(PATH_RECORD, 'hybrid', 100)).toEqual([3200, 3200]);
  });
});
