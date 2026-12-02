import { describe, expect, it } from 'vitest';
import { dotComputeShader, dotRenderShader } from './dotShader';

describe('dot shaders', () => {
  it('compose modifier hooks only into the full variant', () => {
    const full = dotComputeShader('/*common*/', 'fn hookA(p: vec3f, c: DotContext) -> vec3f { return p; }', 'p = hookA(p, ctx);', 'full');
    const plain = dotComputeShader('/*common*/', 'fn hookA(p: vec3f, c: DotContext) -> vec3f { return p; }', 'p = hookA(p, ctx);', 'plain');
    expect(full).toContain('p = hookA(p, ctx);');
    expect(plain).not.toContain('hookA');
    expect(plain).toContain('rec.pslot != 0u');
    expect(full).toContain('rec.pslot == 0u');
    expect(dotRenderShader('/*common*/')).toContain('F.proj * vec4f(d.p.xy');
  });
});
