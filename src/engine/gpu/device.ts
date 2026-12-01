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
}

export async function requestGpu(): Promise<GpuDevice> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) {
    throw new EngineUnavailableError(
      'WebGPU is not available in this browser. Use a current Chrome or Edge (or Safari 26+ / Firefox with WebGPU enabled).',
    );
  }
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new EngineUnavailableError('WebGPU is present but no graphics adapter was found (GPU blocklisted or disabled).');
  // accumulation passes: additive RGBA32F when the GPU can blend it (spec "Accumulation passes")
  const float32Blendable = adapter.features.has('float32-blendable' as GPUFeatureName);
  const device = await adapter.requestDevice({
    requiredFeatures: float32Blendable ? ['float32-blendable' as GPUFeatureName] : [],
    requiredLimits: {
      maxStorageBufferBindingSize: Math.min(adapter.limits.maxStorageBufferBindingSize, 1 << 30),
      maxBufferSize: Math.min(adapter.limits.maxBufferSize, 1 << 30),
    },
  });
  return { adapter, device, format: navigator.gpu.getPreferredCanvasFormat(), float32Blendable };
}
