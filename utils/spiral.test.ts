import { describe, expect, it } from 'vitest';
import { createSeededRandom } from './seededRandom';
import { TREE_BASE_RADIUS, TREE_HEIGHT } from './particleDistribution';
import {
  HEAD_COUNT, SPIRAL_COUNT, SPIRAL_DELTA, SPIRAL_PHASES, SPIRAL_POINT_COUNT, SPIRAL_RADIUS, SPIRAL_TURNS, TRAIL_LENGTH, TRAIL_SPAN,
  buildSpiralLightAttributes, spiralPoint,
} from './spiral';

const r2 = (p: [number, number, number]) => Math.hypot(p[0], p[2]);

describe('spiralPoint', () => {
  it('t = 0 在树底（y = −7），半径 = SPIRAL_RADIUS + SPIRAL_DELTA，方位角 = phase', () => {
    const [x, y, z] = spiralPoint(0, Math.PI / 3);
    expect(y).toBeCloseTo(-TREE_HEIGHT / 2, 10);
    expect(r2([x, y, z])).toBeCloseTo(SPIRAL_RADIUS + SPIRAL_DELTA, 10);
    expect(Math.atan2(z, x)).toBeCloseTo(Math.PI / 3, 10);
  });
  it('t = 1 在树顶（y = 7），半径 = SPIRAL_DELTA', () => {
    const p = spiralPoint(1, 0);
    expect(p[1]).toBeCloseTo(TREE_HEIGHT / 2, 10);
    expect(r2(p)).toBeCloseTo(SPIRAL_DELTA, 10);
  });
  it('半径随 t 单调递减', () => {
    const rs = [0, 0.25, 0.5, 0.75, 1].map((t) => r2(spiralPoint(t, 0)));
    for (let i = 1; i < rs.length; i++) expect(rs[i]).toBeLessThan(rs[i - 1]);
  });
  it('θ 从 0 到 1 增加 2π × SPIRAL_TURNS：t = 0.5 时恰好转过 5π，落在 −x 轴上', () => {
    const p = spiralPoint(0.5, 0);
    expect(p[0]).toBeCloseTo(-(SPIRAL_RADIUS * 0.5 + SPIRAL_DELTA), 10);
    expect(Math.abs(p[2])).toBeLessThan(1e-9);
  });
  it('phase 只旋转、不改变半径和高度', () => {
    for (const t of [0, 0.3, 0.7, 1]) {
      const a = spiralPoint(t, 0), b = spiralPoint(t, Math.PI);
      expect(r2(a)).toBeCloseTo(r2(b), 10);
      expect(a[1]).toBeCloseTo(b[1], 10);
    }
  });
});

describe('螺旋常量关系', () => {
  it('光带在枝梢外、圈数 ≥ 3、拖尾总长 < 0.5', () => {
    expect(SPIRAL_RADIUS).toBeGreaterThan(TREE_BASE_RADIUS);
    expect(SPIRAL_TURNS).toBeGreaterThanOrEqual(3);
    expect(TRAIL_SPAN * TRAIL_LENGTH).toBeLessThan(0.5);
  });
  it('两条光带相位差 π，总点数 2 × 400 × 12 = 9600', () => {
    expect(SPIRAL_PHASES).toEqual([0, Math.PI]);
    expect(SPIRAL_COUNT * HEAD_COUNT * TRAIL_LENGTH).toBe(9600);
    expect(SPIRAL_POINT_COUNT).toBe(9600);
  });
});

describe('buildSpiralLightAttributes', () => {
  const a = buildSpiralLightAttributes(createSeededRandom(5));
  it('position 全 0（位置在 shader 里算），长度 = 9600 × 3', () => {
    expect(a.position).toHaveLength(SPIRAL_POINT_COUNT * 3);
    expect(a.position.every((v) => v === 0)).toBe(true);
  });
  it('aT0 ∈ [0, 1)，aSpiral 只有 0 / 1 且各占一半', () => {
    let ones = 0;
    for (let i = 0; i < SPIRAL_POINT_COUNT; i++) {
      expect(a.aT0[i]).toBeGreaterThanOrEqual(0); expect(a.aT0[i]).toBeLessThan(1);
      if (a.aSpiral[i] === 1) ones++; else expect(a.aSpiral[i]).toBe(0);
    }
    expect(ones).toBe(SPIRAL_POINT_COUNT / 2);
  });
  it('aTrail 每 12 个一组，取 0, 1/12, …, 11/12', () => {
    for (let i = 0; i < SPIRAL_POINT_COUNT; i += TRAIL_LENGTH)
      for (let k = 0; k < TRAIL_LENGTH; k++) expect(a.aTrail[i + k]).toBeCloseTo(k / TRAIL_LENGTH, 6);
  });
  it('确定性', () => {
    expect(Array.from(buildSpiralLightAttributes(createSeededRandom(5)).aT0)).toEqual(Array.from(a.aT0));
  });
});
