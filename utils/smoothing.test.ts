import { describe, expect, it } from 'vitest';
import { dampExpansion } from './smoothing';

// 从 0 开始，以给定帧率向目标 1 平滑指定秒数
function smoothFor(seconds: number, fps: number): number {
  let value = 0;
  const frames = Math.round(seconds * fps);
  for (let i = 0; i < frames; i++) {
    value = dampExpansion(value, 1, 1 / fps);
  }
  return value;
}

describe('dampExpansion', () => {
  it('同样的经过时间，在不同帧率下结果一致', () => {
    expect(smoothFor(1, 60)).toBeCloseTo(smoothFor(1, 120), 10);
  });

  it('一秒后基本到达目标', () => {
    expect(smoothFor(1, 60)).toBeGreaterThan(0.99);
  });

  it('不会越过目标', () => {
    expect(smoothFor(10, 60)).toBeLessThanOrEqual(1);
  });
});
