import { describe, expect, it } from 'vitest';
import { createSeededRandom } from './seededRandom';
import { TIER_COUNT, TREE_BOUNDS_RADIUS, getTierParams, sampleBranchPoint } from './particleDistribution';
import {
  BALL_ALONG_MIN, BALL_ALONG_STEP, BALL_ALONG_STEPS, BALL_COUNT, BALL_RADIUS_MAX, GIFT_COUNT, GIFT_OUTER_LIMIT, GIFT_RADIUS_MAX, GIFT_RADIUS_MIN,
  ORNAMENT_SCATTER_DISTANCE, generateGifts, generateOrnamentBalls, scatterPosition, scatterScale,
} from './ornaments';

const r2 = (p: [number, number, number]) => Math.hypot(p[0], p[2]);

describe('generateGifts', () => {
  const gifts = generateGifts(createSeededRandom(2026));
  it('7 个，尺寸 0.8–1.3，底面坐在 y = −7', () => {
    expect(gifts).toHaveLength(GIFT_COUNT);
    for (const g of gifts) {
      expect(g.size).toBeGreaterThanOrEqual(0.8);
      expect(g.size).toBeLessThanOrEqual(1.3);
      expect(g.position[1]).toBeCloseTo(-7 + g.size / 2, 10);
    }
  });
  it('中心半径 4.0–5.8，外缘（含对角）≤ 6.5', () => {
    for (const g of gifts) {
      const d = r2(g.position);
      expect(d).toBeGreaterThanOrEqual(GIFT_RADIUS_MIN - 1e-9);
      expect(d).toBeLessThanOrEqual(GIFT_RADIUS_MAX + 1e-9);
      expect(d + (g.size / 2) * Math.SQRT2).toBeLessThanOrEqual(GIFT_OUTER_LIMIT + 1e-9);
    }
  });
  it('大致均匀分布：相邻两个的方位角至少相隔 2π/7 − 0.3', () => {
    const angles = gifts.map((g) => Math.atan2(g.position[2], g.position[0])).sort((a, b) => a - b);
    for (let i = 0; i < angles.length; i++) {
      const gap = i === angles.length - 1 ? angles[0] + 2 * Math.PI - angles[i] : angles[i + 1] - angles[i];
      expect(gap).toBeGreaterThanOrEqual((2 * Math.PI) / GIFT_COUNT - 0.3 - 1e-9);
    }
  });
  it('确定性', () => expect(generateGifts(createSeededRandom(2026))).toEqual(gifts));
});

describe('generateOrnamentBalls', () => {
  const balls = generateOrnamentBalls(createSeededRandom(2027));
  it('24 个，半径 0.18–0.25，金色约 70%', () => {
    expect(balls).toHaveLength(BALL_COUNT);
    for (const b of balls) { expect(b.radius).toBeGreaterThanOrEqual(0.18); expect(b.radius).toBeLessThanOrEqual(BALL_RADIUS_MAX); }
    const gold = balls.filter((b) => b.gold).length / BALL_COUNT;
    expect(gold).toBeGreaterThan(0.55);
    expect(gold).toBeLessThan(0.85);
  });
  it('挂在枝条外缘：每个球到某个 along ∈ {0.75, 0.8, …, 0.95} 的枝轴点距离 ≤ 0.3', () => {
    for (const b of balls) {
      let attached = false;
      for (let t = 0; t < TIER_COUNT && !attached; t++)
        for (let j = 0; j < getTierParams(t).branchCount && !attached; j++)
          for (let k = 0; k < BALL_ALONG_STEPS && !attached; k++) {
            const p = sampleBranchPoint(t, j, BALL_ALONG_MIN + k * BALL_ALONG_STEP);
            if (Math.hypot(p[0] - b.position[0], p[1] - b.position[1], p[2] - b.position[2]) <= 0.3) attached = true;
          }
      expect(attached, `球 (${b.position}) 不在任何枝条外缘`).toBe(true);
    }
  });
  it('都在树包围盒内', () => {
    for (const b of balls) {
      expect(r2(b.position)).toBeLessThanOrEqual(TREE_BOUNDS_RADIUS + BALL_RADIUS_MAX + 1e-9);
      expect(b.position[1]).toBeGreaterThanOrEqual(-7);
      expect(b.position[1]).toBeLessThanOrEqual(7);
    }
  });
  it('确定性', () => expect(generateOrnamentBalls(createSeededRandom(2027))).toEqual(balls));
});

describe('scatterScale / scatterPosition', () => {
  it('e = 0 原尺寸，e = 1 缩到 0', () => { expect(scatterScale(1.2, 0)).toBeCloseTo(1.2, 10); expect(scatterScale(1.2, 1)).toBe(0); });
  it('e = 0.5 缩到 0.4 倍', () => expect(scatterScale(2, 0.5)).toBeCloseTo(0.8, 10));
  it('e 超过 1 或为负都夹住：e = 1.5 → 0，e = −0.5 → 原尺寸', () => { expect(scatterScale(2, 1.5)).toBe(0); expect(scatterScale(2, -0.5)).toBeCloseTo(2, 10); });
  it('e = 0 停在原位', () => expect(scatterPosition([1, 2, 3], 0, [0, 0, 0])).toEqual([1, 2, 3]));
  it('e = 1 沿 normalize(x, 0.2y, z) 外移 6', () => {
    const len = Math.hypot(3, -1, 4);
    const p = scatterPosition([3, -5, 4], 1, [0, 0, 0]);
    expect(p[0]).toBeCloseTo(3 + (3 / len) * ORNAMENT_SCATTER_DISTANCE, 10);
    expect(p[1]).toBeCloseTo(-5 + (-1 / len) * ORNAMENT_SCATTER_DISTANCE, 10);
    expect(p[2]).toBeCloseTo(4 + (4 / len) * ORNAMENT_SCATTER_DISTANCE, 10);
  });
  it('轴心处的物体向上飘', () => expect(scatterPosition([0, 0, 0], 1, [0, 0, 0])).toEqual([0, ORNAMENT_SCATTER_DISTANCE, 0]));
  it('e < 0 时按 0 处理', () => expect(scatterPosition([1, 2, 3], -1, [0, 0, 0])).toEqual([1, 2, 3]));
});
