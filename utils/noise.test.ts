import { describe, expect, it } from 'vitest';
import { snoise } from './noise';

// 一批固定的采样点（和种子的伪随机一样每次都相同），铺在 [−8, 8]³ 里
const SAMPLES = Array.from({ length: 2000 }, (_, i) => {
  const x = Math.sin(i * 0.731 + 0.13) * 8;
  const y = Math.sin(i * 0.317 + 1.91) * 8;
  const z = Math.sin(i * 1.113 + 0.37) * 8;
  return [x, y, z] as const;
});

describe('snoise（3D simplex 噪声的 JS 版，和 shaders/noise.ts 的 GLSL 对应）', () => {
  it('输出在 [−1, 1] 内，而且正负都有', () => {
    const values = SAMPLES.map(([x, y, z]) => snoise(x, y, z));
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(-1);
    expect(Math.max(...values)).toBeGreaterThan(0.5);
    expect(Math.min(...values)).toBeLessThan(-0.5);
  });
  it('连续：相邻两点（相距 1e-4）的值差 < 1e-3', () => {
    for (const [x, y, z] of SAMPLES.slice(0, 300)) {
      expect(Math.abs(snoise(x + 1e-4, y, z) - snoise(x, y, z))).toBeLessThan(1e-3);
      expect(Math.abs(snoise(x, y + 1e-4, z) - snoise(x, y, z))).toBeLessThan(1e-3);
      expect(Math.abs(snoise(x, y, z + 1e-4) - snoise(x, y, z))).toBeLessThan(1e-3);
    }
  });
  it('第三个参数（装饰用的时间维）变了值就变', () => {
    const changed = SAMPLES.slice(0, 100).filter(([x, y, z]) => Math.abs(snoise(x, y + 1, z) - snoise(x, y, z)) > 1e-6).length;
    expect(changed).toBeGreaterThan(90);
  });
  it('参考值：算法里任何一步（permute / mod289 / 梯度 / 衰减 / 角点排序）改了，这几个点的输出就会变', () => {
    expect(snoise(0.5, 0.5, 0.5)).toBeCloseTo(-0.212058900074917, 10);
    expect(snoise(1.5, 2.3, -0.7)).toBeCloseTo(-0.382316727010357, 10);
    expect(snoise(-3.2, 0.1, 4.4)).toBeCloseTo(0.142137461241542, 10);
    expect(snoise(12.9898, 78.233, 37.719)).toBeCloseTo(-0.169825863671085, 10);
    // 角点排序（i1 / i2 的 x y z 三个方向各抄错一次）：前四个点都恰好落在查不出 i1 差错的格点上，补两个
    expect(snoise(-0.5, 1.2, 1.9)).toBeCloseTo(-0.0679559370423201, 10);
    expect(snoise(-1.2, -8, 8)).toBeCloseTo(-0.406281739486129, 10);
  });
});
