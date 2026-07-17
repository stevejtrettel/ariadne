# References — WebGPU Platform Facts

Sources consulted for `docs/design/02-platform-probes.md` (read 2026-07-17).

- **webgpufundamentals, "WebGPU Timing"** — https://webgpufundamentals.org/webgpu/lessons/webgpu-timing.html
  The dual-clock methodology: `timestamp-query` on passes (optional feature, must be
  requested at device creation) plus JS-side `performance.now()` /
  `onSubmittedWorkDone`; the warning that timestamp results are
  implementation-defined — "you can use them for debugging and for comparing
  techniques but you cannot trust them to return similar results for all users" — and
  the recommendation of rolling averages and throughput-style measurements.
- **Chrome for Developers, WebGPU developer features** — https://developer.chrome.com/docs/web-platform/webgpu/developer-features
  Timestamp quantization: Chrome reduces timestamp-query resolution to 100 µs as a
  security mitigation; the "WebGPU Developer Features" flag
  (chrome://flags/#enable-webgpu-developer-features) disables quantization for local
  profiling. Basis for the aggregate-K measurement rule in design/02.
- **Chrome Platform Status, WebGPU timestamp queries** — https://chromestatus.com/feature/5136606877188096
  Feature status and the quantization rationale.
