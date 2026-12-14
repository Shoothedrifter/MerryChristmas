import { describe, expect, it } from 'vitest';
import * as C from './particleConstants';

describe('shader 常量', () => {
  it('散开延迟占比在 (0, 1) 内', () => {
    expect(C.DELAY_SPREAD).toBeGreaterThan(0);
    expect(C.DELAY_SPREAD).toBeLessThan(1);
  });
  it('亮核和光带的 HDR 值都超过 bloom 阈值 1.0', () => {
    expect(C.CORE_HDR).toBeGreaterThan(1);
    expect(C.GOLD_HDR).toBeGreaterThan(1);
  });
  it('螺旋系数与旧版 computeParticleTarget 一致，散开手感不变', () => {
    expect(C.SWIRL_PER_UNIT_Y).toBe(0.1);
  });
  it('发光层不是默认层 0', () => {
    expect(C.BLOOM_LAYER).toBeGreaterThan(0);
  });
  it('粒子数不少于 5 万', () => {
    expect(C.PARTICLE_COUNT).toBeGreaterThanOrEqual(50000);
  });
  it('散开距离范围有效', () => {
    expect(C.EXPLODE_MIN).toBeGreaterThan(0);
    expect(C.EXPLODE_MAX).toBeGreaterThan(C.EXPLODE_MIN);
  });
  it('glslFloat 输出带小数点的字面量', () => {
    expect(C.glslFloat(0.3)).toBe('0.3000');
    expect(C.glslFloat(2)).toBe('2.0000');
  });
});
