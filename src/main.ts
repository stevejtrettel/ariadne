// Toolchain smoke test: initialize WebGPU and draw one gradient triangle.
// Throwaway code — it proves TS + Vite + WGSL imports + WebGPU all work,
// and carries no architectural weight.

import smokeTestShader from './shaders/smoke-test.wgsl?raw';

function fail(message: string): never {
  const el = document.getElementById('error')!;
  el.style.display = 'block';
  el.textContent = message;
  throw new Error(message);
}

async function main(): Promise<void> {
  if (!navigator.gpu) {
    fail('WebGPU is not available in this browser.');
  }

  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) {
    fail('No WebGPU adapter found.');
  }
  const device = await adapter.requestDevice();

  const canvas = document.getElementById('canvas') as HTMLCanvasElement;
  canvas.width = canvas.clientWidth * devicePixelRatio;
  canvas.height = canvas.clientHeight * devicePixelRatio;

  const context = canvas.getContext('webgpu');
  if (!context) {
    fail('Could not create a WebGPU canvas context.');
  }
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format });

  const module = device.createShaderModule({ code: smokeTestShader });
  const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs_main' },
    fragment: { module, entryPoint: 'fs_main', targets: [{ format }] },
  });

  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({
    colorAttachments: [
      {
        view: context.getCurrentTexture().createView(),
        loadOp: 'clear',
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
        storeOp: 'store',
      },
    ],
  });
  pass.setPipeline(pipeline);
  pass.draw(3);
  pass.end();
  device.queue.submit([encoder.finish()]);

  console.log('Ariadne smoke test: WebGPU initialized on', adapter.info.vendor || 'unknown vendor');
}

void main();
