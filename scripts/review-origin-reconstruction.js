// Browser-only diagnostic. With the Vite server running, evaluate:
// (await import('/scripts/review-origin-reconstruction.js')).reviewOriginReconstruction()
// No renderer shaders or layouts are changed. Two GPU stages test whether
// the existing normal and spawn origin can be recovered from stored hit data.
export async function reviewOriginReconstruction() {
  const { GPUBufferUsage, GPUShaderStage, GPUMapMode } = globalThis;
  const { acquireDevice } = await import('/src/engine/device.ts');
  const geometry = (await import('/src/geometry/geometry.wgsl?raw')).default;
  const propagator = (await import('/src/propagator/propagator.wgsl?raw')).default;
  const ctx = await acquireDevice(),
    device = ctx.device,
    errors = [];
  device.addEventListener('uncapturederror', (e) => errors.push(e.error.message));
  const add = (a, b) => a.map((v, i) => v + b[i]),
    mul = (a, k) => a.map((v) => v * k),
    norm = (a) => mul(a, 1 / Math.hypot(...a));
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const sub = (a, b) => add(a, mul(b, -1));
  const cases = [];
  let randomState = 19217;
  const random = () => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState / 4294967296;
  };
  const normals = Array.from({ length: 256 }, () => [
    2 * random() - 1,
    2 * random() - 1,
    2 * random() - 1,
  ]);
  for (const k of [1, 16, 128, 255]) {
    const z = k / 256;
    normals.push([Math.sqrt(1 - z * z), 0, z]);
  }
  for (const center of [
    [0, 0, 0],
    [512, 100, 1024],
    [-512, -100, -1024],
  ]) {
    for (const n0 of normals)
      for (const inside of [false, true])
        for (const side of [-1, 1]) {
          const n = norm(n0),
            radius = 2;
          cases.push([
            [0, side, 0, 0],
            [...center, radius],
            [0, 0, 0, 0],
            [0, 0, 0, 0],
            [0, 0, 0, 0],
            [...(inside ? center : add(center, mul(n, 3 * radius))), 0],
            [...mul(n, inside ? 1 : -1), 0],
            [0, 0, 0, 0],
          ]);
        }
    const v = [
      [-1, -1, 0],
      [-1, 1, 0],
      [1, 1, 0.2],
      [1, -1, -0.3],
    ].map((p) => add(center, p));
    for (const tri of [0, 1])
      for (const side of [-1, 1]) {
        const [a, b, c] = tri ? [v[0], v[2], v[3]] : [v[0], v[1], v[2]];
        const target = add(add(mul(a, 0.2), mul(b, 0.3)), mul(c, 0.5)),
          n = norm(cross(sub(b, a), sub(c, a)));
        cases.push([
          [1, side, tri, 0],
          ...v.map((p) => [...p, 0]),
          [...add(target, mul(n, 2)), 0],
          [...mul(n, -1), 0],
          [0, 0, 0, 0],
        ]);
      }
  }
  const count = cases.length;
  const code =
    geometry +
    '\n' +
    propagator +
    `\n
 @group(0) @binding(0) var<storage,read> inputs:array<vec4f>;
 @group(0) @binding(1) var<storage,read_write> state:array<vec4f>;
 @group(0) @binding(2) var<storage,read_write> result:array<vec4u>;
 @compute @workgroup_size(64) fn construct(@builtin(global_invocation_id) gid:vec3u){
  let i=gid.x;if(i>=${count}u){return;}let b=i*8u;var hit=geometry_miss();
  if(inputs[b].x==0.0){let c=inputs[b+1u];hit=intersect_sphere(c.xyz,c.w,inputs[b+5u].xyz,inputs[b+6u].xyz,0.0);}
  else{hit=intersect_quad(inputs[b+1u].xyz,inputs[b+2u].xyz,inputs[b+3u].xyz,inputs[b+4u].xyz,inputs[b+5u].xyz,inputs[b+6u].xyz,0.0);}
  state[i*4u]=vec4f(hit.position,hit.t);
  let direction=inputs[b].y*normalize(hit.normal+vec3f(.13,-.17,.23));
  state[i*4u+1u]=vec4f(direction,0.0);
  var n=hit.normal;if(dot(direction,n)<0.0){n=-n;}
  state[i*4u+2u]=vec4f(propagator_offset_origin(hit.position,n),0.0);
  state[i*4u+3u]=vec4f(hit.normal,0.0);
 }
 @compute @workgroup_size(64) fn reconstruct(@builtin(global_invocation_id) gid:vec3u){
  let i=gid.x;if(i>=${count}u){return;}let b=i*8u;let position=state[i*4u].xyz;var normal=vec3f(0.0);
  if(inputs[b].x==0.0){let c=inputs[b+1u];normal=(position-c.xyz)*(1.0/c.w);}
  else{let a=inputs[b+1u].xyz;var b1=inputs[b+2u].xyz;var c=inputs[b+3u].xyz;
   if(inputs[b].z==1.0){b1=inputs[b+3u].xyz;c=inputs[b+4u].xyz;}
   normal=normalize(cross(b1-a,c-a));}
  let same_normal=all(bitcast<vec3u>(normal)==bitcast<vec3u>(state[i*4u+3u].xyz));
  var spawn_normal=normal;if(dot(state[i*4u+1u].xyz,normal)<0.0){spawn_normal=-normal;}
  let origin=propagator_offset_origin(position,spawn_normal);
  let same_origin=all(bitcast<vec3u>(origin)==bitcast<vec3u>(state[i*4u+2u].xyz));
  result[i]=vec4u(select(0u,1u,state[i*4u].w>=0.0),select(0u,1u,same_normal),select(0u,1u,same_origin),u32(max(max(abs(bitcast<vec3i>(origin)-bitcast<vec3i>(state[i*4u+2u].xyz)).x,abs(bitcast<vec3i>(origin)-bitcast<vec3i>(state[i*4u+2u].xyz)).y),abs(bitcast<vec3i>(origin)-bitcast<vec3i>(state[i*4u+2u].xyz)).z)));
 }`;
  try {
    device.pushErrorScope('validation');
    const module = device.createShaderModule({ code });
    const compile = await module.getCompilationInfo();
    if (compile.messages.some((m) => m.type === 'error'))
      return { compile: compile.messages.map((m) => m.message) };
    const usage = GPUBufferUsage;
    const input = device.createBuffer({ size: count * 128, usage: usage.STORAGE | usage.COPY_DST });
    device.queue.writeBuffer(input, 0, new Float32Array(cases.flat(2)));
    const state = device.createBuffer({ size: count * 64, usage: usage.STORAGE });
    const output = device.createBuffer({ size: count * 16, usage: usage.STORAGE | usage.COPY_SRC });
    const read = device.createBuffer({ size: count * 16, usage: usage.COPY_DST | usage.MAP_READ });
    const layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
    const group = device.createBindGroup({
      layout,
      entries: [
        { binding: 0, resource: { buffer: input } },
        { binding: 1, resource: { buffer: state } },
        { binding: 2, resource: { buffer: output } },
      ],
    });
    const encoder = device.createCommandEncoder();
    for (const entryPoint of ['construct', 'reconstruct']) {
      const pipeline = device.createComputePipeline({
        layout: pipelineLayout,
        compute: { module, entryPoint },
      });
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(Math.ceil(count / 64));
      pass.end();
    }
    encoder.copyBufferToBuffer(output, 0, read, 0, count * 16);
    device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const values = new Uint32Array(read.getMappedRange()),
      failures = [];
    let normalMismatches = 0,
      originMismatches = 0,
      misses = 0,
      maxOriginUlps = 0;
    for (let i = 0; i < count; i++) {
      maxOriginUlps = Math.max(maxOriginUlps, values[i * 4 + 3]);
      if (!values[i * 4]) misses++;
      if (!values[i * 4 + 1]) normalMismatches++;
      if (!values[i * 4 + 2]) originMismatches++;
      if (values[i * 4 + 2] !== 1 && failures.length < 3)
        failures.push({ i, result: [...values.slice(i * 4, i * 4 + 4)] });
    }
    const validation = await device.popErrorScope();
    return {
      count,
      spheres: count - 12,
      quadCases: 12,
      normalMismatches,
      originMismatches,
      misses,
      maxOriginUlps,
      examples: failures,
      validation: validation?.message ?? null,
      errors,
      bitExact:
        misses === 0 &&
        normalMismatches === 0 &&
        originMismatches === 0 &&
        !validation &&
        errors.length === 0,
    };
  } finally {
    device.destroy();
  }
}
