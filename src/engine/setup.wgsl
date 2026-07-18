// The P3 idiom's setup kernel: convert a queue count into indirect dispatch
// args and zero the next queue's counter — count, convert, dispatch, all
// device-side, no readback (docs/overview/02). Own module: its @group(0)
// bindings are unrelated to the render kernels'.

@group(0) @binding(0) var<storage, read> setup_in_count: u32;
@group(0) @binding(1) var<storage, read_write> setup_args: array<u32, 3>;
@group(0) @binding(2) var<storage, read_write> setup_next_count: u32;

@compute @workgroup_size(1)
fn setup_main() {
  setup_args[0] = (setup_in_count + 63u) / 64u;
  setup_args[1] = 1u;
  setup_args[2] = 1u;
  setup_next_count = 0u;
}
