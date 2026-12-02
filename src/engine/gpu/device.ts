/** WebGPU adapter/device acquisition with a clear failure reason. */
export class EngineUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EngineUnavailableError';
  }
}

export interface GpuDevice {
  adapter: GPUAdapter;
  device: GPUDevice;
  format: GPUTextureFormat;
  /** RGBA32F targets can blend (accumulation sums passes in float32 when true, else RGBA16F running average). */
  float32Blendable: boolean;
  /** Human-readable adapter name (vendor, architecture, description), for the status strip and About. */
  adapterName: string;
  /** GPU timestamp queries are enabled on the device. */
  timestampQuery: boolean;
}

/** "vendor architecture (description)" from GPUAdapterInfo; empty fields are skipped. */
export function describeAdapter(info: { vendor?: string; architecture?: string; device?: string; description?: string } | undefined): string {
  if (!info) return 'unknown GPU';
  const parts = [info.vendor, info.architecture, info.device].filter((x) => x && String(x).trim());
  const name = parts.join(' ') || 'unknown GPU';
  return info.description && info.description.trim() ? `${name} (${info.description.trim()})` : name;
}

export async function requestGpu(): Promise<GpuDevice> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) {
    throw new EngineUnavailableError(
      'WebGPU is not available in this browser. Use a current Chrome or Edge (or Safari 26+ / Firefox with WebGPU enabled).',
    );
  }
  // Ask for the discrete GPU. Chrome on Windows may ignore the hint: Windows Settings > System > Display >
  // Graphics > (browser) > High performance forces it (docs/STATUS.md).
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new EngineUnavailableError('WebGPU is present but no graphics adapter was found (GPU blocklisted or disabled).');
  // accumulation passes: additive RGBA32F when the GPU can blend it (spec "Accumulation passes")
  const float32Blendable = adapter.features.has('float32-blendable' as GPUFeatureName);
  const timestampQuery = adapter.features.has('timestamp-query' as GPUFeatureName);
  const features: GPUFeatureName[] = [];
  if (float32Blendable) features.push('float32-blendable' as GPUFeatureName);
  if (timestampQuery) features.push('timestamp-query' as GPUFeatureName);
  const info = (adapter as unknown as { info?: GPUAdapterInfo }).info;
  const adapterName = describeAdapter(info);
  console.info(`[engine] WebGPU adapter: ${adapterName}`);
  const device = await adapter.requestDevice({
    requiredFeatures: features,
    requiredLimits: {
      maxStorageBufferBindingSize: Math.min(adapter.limits.maxStorageBufferBindingSize, 1 << 30),
      maxBufferSize: Math.min(adapter.limits.maxBufferSize, 1 << 30),
    },
  });
  return { adapter, device, format: navigator.gpu.getPreferredCanvasFormat(), float32Blendable, adapterName, timestampQuery };
}
