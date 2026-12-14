import { describe, expect, it } from 'vitest';
import { createSeededRandom } from './seededRandom';

describe('createSeededRandom', () => {
  it('同一种子输出完全一致', () => {
    const a = createSeededRandom(42);
    const b = createSeededRandom(42);
    for (let i = 0; i < 100; i++) expect(a()).toBe(b());
  });
  it('结果始终在 [0, 1) 内', () => {
    const r = createSeededRandom(7);
    for (let i = 0; i < 10000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
  it('不同种子的首个值不同', () => {
    expect(createSeededRandom(1)()).not.toBe(createSeededRandom(2)());
  });
  it('近似均匀：[0, 0.5) 占 50% ± 2%', () => {
    const r = createSeededRandom(3);
    let low = 0;
    for (let i = 0; i < 10000; i++) if (r() < 0.5) low++;
    expect(low / 10000).toBeGreaterThan(0.48);
    expect(low / 10000).toBeLessThan(0.52);
  });
});
