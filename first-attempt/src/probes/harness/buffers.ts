// Buffer helpers: creation with data, and readback for verification.

import type { DeviceContext } from '../../engine/device';

export function createBufferWithData(
  ctx: DeviceContext,
  data: Uint32Array | Float32Array,
  usage: GPUBufferUsageFlags,
): GPUBuffer {
  const buffer = ctx.device.createBuffer({
    size: Math.max(16, Math.ceil(data.byteLength / 4) * 4),
    usage: usage | GPUBufferUsage.COPY_DST,
  });
  ctx.device.queue.writeBuffer(buffer, 0, data.buffer, data.byteOffset, data.byteLength);
  return buffer;
}

export function createZeroBuffer(
  ctx: DeviceContext,
  byteLength: number,
  usage: GPUBufferUsageFlags,
): GPUBuffer {
  return ctx.device.createBuffer({ size: byteLength, usage: usage | GPUBufferUsage.COPY_DST });
}

/** Copy a storage buffer to a staging buffer and read it back as u32s. */
export async function readbackU32(
  ctx: DeviceContext,
  source: GPUBuffer,
  byteLength: number,
): Promise<Uint32Array> {
  const staging = ctx.device.createBuffer({
    size: byteLength,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const encoder = ctx.device.createCommandEncoder();
  encoder.copyBufferToBuffer(source, 0, staging, 0, byteLength);
  ctx.device.queue.submit([encoder.finish()]);
  await staging.mapAsync(GPUMapMode.READ);
  const data = new Uint32Array(staging.getMappedRange().slice(0));
  staging.unmap();
  staging.destroy();
  return data;
}

/** First index at which two u32 views differ, or -1 if identical. */
export function firstMismatch(a: Uint32Array, b: Uint32Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return a.length === b.length ? -1 : n;
}
