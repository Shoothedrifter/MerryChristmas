import { describe, expect, it } from 'vitest';
import { GOLDEN_ANGLE, TREE_BASE_RADIUS, TIER_RADIUS_MARGIN } from './particleDistribution';
import { createSeededRandom } from './seededRandom';
import { FRAME_SLOT_COUNT, applySlots, assignSlots, generateFrameSlots } from './frameSlots';
import { VELVET_TREE_SHAPE, remapTreeY } from './treeShape';

const pOf = (i: number) => 0.08 + (0.78 * i) / 11;
const tipRadius = (i: number) => TREE_BASE_RADIUS * (1 - pOf(i)) + TIER_RADIUS_MARGIN;
const seeds = Array.from({ length: 50 }, (_, i) => i + 1);

describe('generateFrameSlots', () => {
  it('正好 12 个位', () => {
    expect(generateFrameSlots(createSeededRandom(7))).toHaveLength(FRAME_SLOT_COUNT);
  });
  it('高度严格递增，而且在树的 8%–86% 之间（y ∈ [−1.8, 5.1] 加 ±0.2 抖动）', () => {
    for (const seed of seeds) {
      const s = generateFrameSlots(createSeededRandom(seed));
      for (let i = 1; i < 12; i++) expect(s[i].position[1]).toBeGreaterThan(s[i - 1].position[1]);
      expect(s[0].position[1]).toBeGreaterThan(-2.5 + 8.8 * 0.08 - 0.21);
      expect(s[11].position[1]).toBeLessThan(-2.5 + 8.8 * 0.86 + 0.21);
    }
  });
  it('相邻两条射线的夹角 ≈ 黄金角（容差 0.31 rad = 抖动 ±0.15 × 2）', () => {
    // 从位置只能反推出 atan2 后的角度（会绕回 2π）；原始相邻差 G ± 0.3 都 < π，所以归一化到 (0, π] 后夹角仍 ≈ G
    for (const seed of seeds) {
      const s = generateFrameSlots(createSeededRandom(seed));
      const theta = s.map((f) => Math.atan2(f.position[2], f.position[0]));
      for (let i = 1; i < 12; i++) {
        let d = Math.abs(theta[i] - theta[i - 1]);
        d = Math.min(d, 2 * Math.PI - d);
        expect(Math.abs(d - GOLDEN_ANGLE)).toBeLessThanOrEqual(0.31);
      }
    }
  });
  it('每个位到树轴的水平距离 ≥ 该高度枝梢半径 × 0.9（相框露在枝梢外）', () => {
    for (const seed of seeds) {
      const s = generateFrameSlots(createSeededRandom(seed));
      s.forEach((f, i) => expect(Math.hypot(f.position[0], f.position[2])).toBeGreaterThanOrEqual(tipRadius(i) * 0.9));
    }
  });
  it('facing 是单位向量、水平投影径向朝外、y 分量在 (0.05, 0.2)', () => {
    for (const seed of seeds) {
      for (const f of generateFrameSlots(createSeededRandom(seed))) {
        expect(Math.hypot(...f.facing)).toBeCloseTo(1, 6);
        expect(f.facing[1]).toBeGreaterThan(0.05);
        expect(f.facing[1]).toBeLessThan(0.2);
        // facing 略向上（y ≈ 0.12），所以和径向单位向量的点积 ≈ 0.993 而不是 1；要查的是水平投影和径向同向
        const radial = Math.hypot(f.position[0], f.position[2]);
        const facingH = Math.hypot(f.facing[0], f.facing[2]);
        expect((f.facing[0] * f.position[0] + f.facing[2] * f.position[2]) / (facingH * radial)).toBeCloseTo(1, 6);
      }
    }
  });
  it('roll 在 ±8° 内；同 seed 可重现，不同 seed 至少一个 roll 不同', () => {
    for (const seed of seeds) {
      for (const f of generateFrameSlots(createSeededRandom(seed))) expect(Math.abs(f.roll)).toBeLessThanOrEqual(8 * Math.PI / 180);
    }
    expect(generateFrameSlots(createSeededRandom(3))).toEqual(generateFrameSlots(createSeededRandom(3)));
    expect(generateFrameSlots(createSeededRandom(3))).not.toEqual(generateFrameSlots(createSeededRandom(4)));
  });
  it('第二参 shape（Pink Velvet）：position = remapTreePoint(默认 position)——y 在 [−6.868, 6.442] 之内、水平 × 1.034；facing / roll 不变；消耗不变', () => {
    for (const seed of seeds) {
      const plain = generateFrameSlots(createSeededRandom(seed));
      const shaped = generateFrameSlots(createSeededRandom(seed), VELVET_TREE_SHAPE);
      // 传 undefined 和不传等价
      expect(generateFrameSlots(createSeededRandom(seed), undefined)).toEqual(plain);
      expect(shaped).toHaveLength(plain.length);
      plain.forEach((f, i) => {
        const s = shaped[i];
        expect(s.position[0]).toBeCloseTo(f.position[0] * 1.034, 10);
        expect(s.position[1]).toBeCloseTo(remapTreeY(f.position[1], VELVET_TREE_SHAPE), 10);
        expect(s.position[2]).toBeCloseTo(f.position[2] * 1.034, 10);
        expect(s.position[1]).toBeGreaterThanOrEqual(-6.868);
        expect(s.position[1]).toBeLessThanOrEqual(6.442);
        expect(s.facing).toEqual(f.facing);
        expect(s.roll).toBe(f.roll);
      });
    }
  });
});

describe('assignSlots', () => {
  it('spec 的五个例子', () => {
    expect(assignSlots(12)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(assignSlots(3)).toEqual([0, 5, 11]);
    expect(assignSlots(2)).toEqual([0, 11]);
    expect(assignSlots(1)).toEqual([5]);
    expect(assignSlots(0)).toEqual([]);
  });
  it('任意 n ∈ 1..12：互不重复、严格递增、都在 0..11', () => {
    for (let n = 1; n <= 12; n++) {
      const s = assignSlots(n);
      expect(s).toHaveLength(n);
      s.forEach((v, i) => { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(11); if (i > 0) expect(v).toBeGreaterThan(s[i - 1]); });
    }
  });
});

describe('applySlots', () => {
  const f = (id: string, slot: number) => ({ id, slot, photoUrl: `https://x/photos/t/${id}.jpg`, message: '' });
  it('按顺序赋 slot：3 个 → [0, 5, 11]；1 个 → [5]；空 → []', () => {
    expect(applySlots([f('a', 7), f('b', 2), f('c', 9)]).map((x) => [x.id, x.slot])).toEqual([['a', 0], ['b', 5], ['c', 11]]);
    expect(applySlots([f('a', 3)]).map((x) => x.slot)).toEqual([5]);
    expect(applySlots([])).toEqual([]);
  });
  it('不改原数组，其他字段原样保留', () => {
    const src = [f('a', 1)]; const out = applySlots(src);
    expect(src[0].slot).toBe(1); expect(out[0]).not.toBe(src[0]); expect(out[0].photoUrl).toBe(src[0].photoUrl);
  });
});
