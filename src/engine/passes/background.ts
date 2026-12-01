/** Draws the project frame rectangle in the background colour (outside it is the canvas clear colour). */
import type { mat4 } from 'gl-matrix';

const WGSL = /* wgsl */ `
struct U { m: mat4x4f, color: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  var c = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  return u.m * vec4f(c[vi], 0.5, 1.0);
}
@fragment fn fs() -> @location(0) vec4f { return vec4f(u.color.rgb * u.color.a, u.color.a); }
`;

export class BackgroundPass {
  private pipeline: GPURenderPipeline;
  private uniform: GPUBuffer;
  private bindGroup: GPUBindGroup;

  constructor(private device: GPUDevice, format: GPUTextureFormat) {
    const module = device.createShaderModule({ label: 'background', code: WGSL });
    this.pipeline = device.createRenderPipeline({
      label: 'background',
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    });
    this.uniform = device.createBuffer({ size: 80, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.bindGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.uniform } }],
    });
  }

  /** view2d maps frame NDC to canvas NDC (camera.viewMatrix2D). */
  encode(pass: GPURenderPassEncoder, view2d: mat4, color: readonly number[]) {
    const data = new Float32Array(20);
    data.set(view2d as Float32Array, 0);
    data.set([color[0], color[1], color[2], color[3] ?? 1], 16);
    this.device.queue.writeBuffer(this.uniform, 0, data);
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.draw(6);
  }

  destroy() {
    this.uniform.destroy();
  }
}
