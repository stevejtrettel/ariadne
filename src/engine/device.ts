// Device acquisition and capability reporting. Optional features (timestamp
// queries) are detected and exploited, never required — the portable floor is
// the design target (docs/overview/02, §optional capabilities).

export interface DeviceContext {
  readonly device: GPUDevice;
  readonly adapterInfo: GPUAdapterInfo;
  readonly hasTimestamps: boolean;
  readonly hasSubgroups: boolean;
  /** Snapshot for stamping result rows. */
  readonly report: CapabilityReport;
}

export interface CapabilityReport {
  readonly vendor: string;
  readonly architecture: string;
  readonly device: string;
  readonly description: string;
  readonly features: string[];
  readonly limits: Record<string, number>;
  readonly userAgent: string;
  readonly date: string;
}

export async function acquireDevice(): Promise<DeviceContext> {
  if (!('gpu' in navigator)) {
    throw new Error('WebGPU is not available in this browser.');
  }
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('No WebGPU adapter available.');

  const hasTimestamps = adapter.features.has('timestamp-query');
  const hasSubgroups = adapter.features.has('subgroups' as GPUFeatureName);
  const device = await adapter.requestDevice({
    requiredFeatures: [
      ...(hasTimestamps ? (['timestamp-query'] as GPUFeatureName[]) : []),
      ...(hasSubgroups ? (['subgroups'] as GPUFeatureName[]) : []),
    ],
    // Detect-and-exploit (docs/overview/02): the hybrid queue layout needs 10
    // storage buffers per stage; request whatever this adapter offers beyond
    // the 8-buffer floor. Designs must still *work* at the floor — hybrid is
    // access-pattern machinery, conditional by nature (design/03).
    requiredLimits: {
      maxStorageBuffersPerShaderStage: adapter.limits.maxStorageBuffersPerShaderStage,
    },
  });
  // A validation error no-ops the offending work but the frame "succeeds" —
  // results computed from no-op dispatches look plausible and are garbage
  // (this bit us in the probes' first run). Make every error loud.
  device.addEventListener('uncapturederror', (event) => {
    console.error(`PROBE UNCAPTURED GPU ERROR: ${event.error.message}`);
  });

  const limits: Record<string, number> = {};
  for (const key of [
    'maxComputeWorkgroupSizeX',
    'maxComputeWorkgroupsPerDimension',
    'maxComputeInvocationsPerWorkgroup',
    'maxStorageBuffersPerShaderStage',
    'maxStorageBufferBindingSize',
    'maxBufferSize',
  ] as const) {
    limits[key] = device.limits[key];
  }

  return {
    device,
    adapterInfo: adapter.info,
    hasTimestamps,
    hasSubgroups,
    report: {
      vendor: adapter.info.vendor,
      architecture: adapter.info.architecture,
      device: adapter.info.device,
      description: adapter.info.description,
      features: [...device.features].sort(),
      limits,
      userAgent: navigator.userAgent,
      date: new Date().toISOString().slice(0, 10),
    },
  };
}
