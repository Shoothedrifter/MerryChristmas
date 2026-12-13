import { describe, expect, it } from 'vitest';
import { sampleConeHeight } from './particleDistribution';

describe('sampleConeHeight', () => {
  it('结果始终在 [0, 1] 内', () => {
    for (let i = 0; i < 1000; i++) {
      const y = sampleConeHeight();
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(1);
    }
  });

  it('按体积均匀分布：圆锥下半部分的粒子约占 87.5%', () => {
    // 圆锥在 y ∈ [0, 0.5] 区间的体积占比 = 1 − (1 − 0.5)³ = 0.875
    const samples = 10000;
    let belowHalf = 0;
    for (let i = 0; i < samples; i++) {
      const y = sampleConeHeight(() => (i + 0.5) / samples);
      if (y <= 0.5) belowHalf++;
    }
    expect(belowHalf / samples).toBeCloseTo(0.875, 5);
  });
});
