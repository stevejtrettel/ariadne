// The record-layout utility — design/00's one sanctioned early abstraction:
// it keeps TypeScript byte offsets and WGSL queue-access code in agreement,
// and nothing else (layout only; no queue codegen beyond load/append, no
// variants). Design/05 fixed the record shape — vec4-grouped lanes — so a
// record spec is a list of named vec4 groups, and the hybrid layout is a
// chunking of those groups (experiment 002's variable).
//
// Emitted WGSL binding convention, @group(2) (the queue group):
//   binding 0, 1: input queue data (chunk 0, chunk 1 — AoS uses 0 only)
//   binding 2, 3: output queue data (likewise)
//   binding 4:    input queue count (u32, read)
//   binding 5:    output queue count (atomic<u32>)
// Emitted functions (same names for both layouts, so kernels swap by
// assembling a different snippet): queue_in_count(), queue_load(i) -> REC,
// queue_append(rec).

export interface RecordSpec {
  /** WGSL struct name. */
  readonly name: string;
  /** vec4 lane groups, in memory order. Field g<i> in the struct. */
  readonly groupCount: number;
  /** Hybrid chunking: group indices per chunk (exactly 2 chunks). */
  readonly chunks: readonly [readonly number[], readonly number[]];
}

/** The milestone-1 path record (design/05): position+prevPdf, direction+
 * bounceFlags, throughput, identity+reserved. Hybrid chunking pairs the
 * geometric groups and the shading groups (the P4/P5c hybrid×2 shape). */
export const PATH_RECORD: RecordSpec = {
  name: 'PathRecord',
  groupCount: 4,
  chunks: [
    [0, 1],
    [2, 3],
  ],
};

export type RecordLayout = 'aos' | 'hybrid';

/** Byte offset of (group, lane) within one record — the TS-side authority.
 * Layout-independent within a chunk's stream; `stride` is bytes per record
 * per stream (AoS: one stream; hybrid: per-chunk streams). */
export function recordByteOffsets(spec: RecordSpec): {
  readonly strideBytes: number;
  offsetOf(group: number, lane: number): number;
} {
  return {
    strideBytes: spec.groupCount * 16,
    offsetOf(group: number, lane: number): number {
      if (group >= spec.groupCount || lane >= 4) throw new RangeError('bad field address');
      return group * 16 + lane * 4;
    },
  };
}

export function emitRecordWgsl(spec: RecordSpec, layout: RecordLayout): string {
  const fields = Array.from({ length: spec.groupCount }, (_, i) => `  g${i}: vec4f,`).join('\n');
  const struct = `struct ${spec.name} {\n${fields}\n}`;

  const counts = `
@group(2) @binding(4) var<storage, read> queue_in_count: u32;
@group(2) @binding(5) var<storage, read_write> queue_out_count: atomic<u32>;`;

  if (layout === 'aos') {
    const stride = spec.groupCount;
    const loads = Array.from(
      { length: spec.groupCount },
      (_, i) => `  rec.g${i} = queue_in_data[base + ${i}u];`,
    ).join('\n');
    const stores = Array.from(
      { length: spec.groupCount },
      (_, i) => `  queue_out_data[base + ${i}u] = rec.g${i};`,
    ).join('\n');
    return `// ${spec.name}, AoS layout (emitted by record-layout.ts — do not edit)
${struct}
${counts}
@group(2) @binding(0) var<storage, read> queue_in_data: array<vec4f>;
@group(2) @binding(2) var<storage, read_write> queue_out_data: array<vec4f>;

fn queue_load(i: u32) -> ${spec.name} {
  let base = i * ${stride}u;
  var rec: ${spec.name};
${loads}
  return rec;
}

fn queue_append(rec: ${spec.name}) {
  let slot = atomicAdd(&queue_out_count, 1u);
  let base = slot * ${stride}u;
${stores}
}
`;
  }

  // Hybrid: two chunked streams, dense within each.
  const [c0, c1] = spec.chunks;
  const chunkLoads = (chunk: readonly number[], buffer: string) =>
    chunk
      .map((g, j) => `  rec.g${g} = ${buffer}[base${buffer.endsWith('1') ? '1' : '0'} + ${j}u];`)
      .join('\n');
  const chunkStores = (chunk: readonly number[], buffer: string) =>
    chunk
      .map((g, j) => `  ${buffer}[base${buffer.endsWith('1') ? '1' : '0'} + ${j}u] = rec.g${g};`)
      .join('\n');
  return `// ${spec.name}, hybrid×2 layout (emitted by record-layout.ts — do not edit)
${struct}
${counts}
@group(2) @binding(0) var<storage, read> queue_in_c0: array<vec4f>;
@group(2) @binding(1) var<storage, read> queue_in_c1: array<vec4f>;
@group(2) @binding(2) var<storage, read_write> queue_out_c0: array<vec4f>;
@group(2) @binding(3) var<storage, read_write> queue_out_c1: array<vec4f>;

fn queue_load(i: u32) -> ${spec.name} {
  let base0 = i * ${c0.length}u;
  let base1 = i * ${c1.length}u;
  var rec: ${spec.name};
${chunkLoads(c0, 'queue_in_c0')}
${chunkLoads(c1, 'queue_in_c1')}
  return rec;
}

fn queue_append(rec: ${spec.name}) {
  let slot = atomicAdd(&queue_out_count, 1u);
  let base0 = slot * ${c0.length}u;
  let base1 = slot * ${c1.length}u;
${chunkStores(c0, 'queue_out_c0')}
${chunkStores(c1, 'queue_out_c1')}
}
`;
}

/** Buffer sizes (bytes) per queue stream for `capacity` records. AoS: one
 * stream [full]; hybrid: two streams split by chunk. */
export function queueStreamBytes(
  spec: RecordSpec,
  layout: RecordLayout,
  capacity: number,
): number[] {
  if (layout === 'aos') return [capacity * spec.groupCount * 16];
  return [capacity * spec.chunks[0].length * 16, capacity * spec.chunks[1].length * 16];
}
