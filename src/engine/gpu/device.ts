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
}

export async function requestGpu(): Promise<GpuDevice> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) {
    throw new EngineUnavailableError(
      'WebGPU is not available in this browser. Use a current Chrome or Edge (or Safari 26+ / Firefox with WebGPU enabled).',
    );
  }
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new EngineUnavailableError('WebGPU is present but no graphics adapter was found (GPU blocklisted or disabled).');
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: Math.min(adapter.limits.maxStorageBufferBindingSize, 1 << 30),
      maxBufferSize: Math.min(adapter.limits.maxBufferSize, 1 << 30),
    },
  });
  return { adapter, device, format: navigator.gpu.getPreferredCanvasFormat() };
}
