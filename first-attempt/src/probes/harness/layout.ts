// Explicit shared bind-group layouts. With layout:'auto' each entry point gets
// a layout containing only the bindings it statically uses, so one bind group
// cannot serve a family of kernels — and binding unused entries is a validation
// error that silently no-ops the dispatch. Probes with multiple entry points
// over one buffer set therefore declare the layout explicitly.

import type { DeviceContext } from '../../engine/device';

export type BindingKind = 'storage' | 'uniform';

export interface SharedLayout {
  readonly bindGroupLayout: GPUBindGroupLayout;
  readonly pipelineLayout: GPUPipelineLayout;
  bindGroup(buffers: GPUBuffer[]): GPUBindGroup;
}

export function createSharedLayout(ctx: DeviceContext, kinds: BindingKind[]): SharedLayout {
  const bindGroupLayout = ctx.device.createBindGroupLayout({
    entries: kinds.map((kind, binding) => ({
      binding,
      visibility: GPUShaderStage.COMPUTE,
      buffer: { type: kind === 'uniform' ? 'uniform' : 'storage' },
    })),
  });
  const pipelineLayout = ctx.device.createPipelineLayout({
    bindGroupLayouts: [bindGroupLayout],
  });
  return {
    bindGroupLayout,
    pipelineLayout,
    bindGroup(buffers: GPUBuffer[]): GPUBindGroup {
      return ctx.device.createBindGroup({
        layout: bindGroupLayout,
        entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
    },
  };
}
