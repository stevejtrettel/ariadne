// Toolchain smoke test: fullscreen triangle with a UV gradient.
// This file exists to prove the WGSL import pipeline works end to end.
// It is throwaway and carries no architectural weight.

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOutput {
  // One triangle covering the screen: (-1,-1), (3,-1), (-1,3).
  let x = f32(i32(index) / 2) * 4.0 - 1.0;
  let y = f32(i32(index) % 2) * 4.0 - 1.0;
  var out: VertexOutput;
  out.position = vec4f(x, y, 0.0, 1.0);
  out.uv = vec2f(x, y) * 0.5 + 0.5;
  return out;
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4f {
  return vec4f(in.uv, 0.25, 1.0);
}
