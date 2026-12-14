import { describe, expect, it } from 'vitest';
import { createSeededRandom } from './seededRandom';
import {
  BRANCH_RATIO, FILL_RATIO, GOLDEN_ANGLE, TIER_COUNT, TIER_RADIUS_MARGIN, TREE_BASE_RADIUS,
  TREE_BOUNDS_RADIUS, TREE_TOP_Y, TRUNK_RATIO, TRUNK_TOP_Y,
  branchHash, generateTreeParticles, getTierParams, sampleBranchPoint,
} from './particleDistribution';

const r2 = (p: [number, number, number]) => Math.hypot(p[0], p[2]);

describe('getTierParams', () => {
  it('底层：y = TRUNK_TOP_Y、半径 = 底半径 + 余量、10 条枝、无方位偏移', () => {
    const t = getTierParams(0);
    expect(t.y).toBeCloseTo(TRUNK_TOP_Y, 10);
    expect(t.radius).toBeCloseTo(TREE_BASE_RADIUS + TIER_RADIUS_MARGIN, 10);
    expect(t.branchCount).toBe(10);
    expect(t.azimuthOffset).toBe(0);
  });
  it('顶层：y = TREE_TOP_Y、半径 = 余量、3 条枝、方位偏移 = 15 × 黄金角', () => {
    const t = getTierParams(TIER_COUNT - 1);
    expect(t.y).toBeCloseTo(TREE_TOP_Y, 10);
    expect(t.radius).toBeCloseTo(TIER_RADIUS_MARGIN, 10);
    expect(t.branchCount).toBe(3);
    expect(t.azimuthOffset).toBeCloseTo((TIER_COUNT - 1) * GOLDEN_ANGLE, 10);
  });
  it('相邻层间距相等', () => {
    const gap = getTierParams(1).y - getTierParams(0).y;
    for (let i = 2; i < TIER_COUNT; i++) expect(getTierParams(i).y - getTierParams(i - 1).y).toBeCloseTo(gap, 10);
  });
  it('枝条数单调不增', () => {
    for (let i = 1; i < TIER_COUNT; i++) expect(getTierParams(i).branchCount).toBeLessThanOrEqual(getTierParams(i - 1).branchCount);
  });
  it('相邻层方位角错开一个黄金角', () => {
    for (let i = 1; i < TIER_COUNT; i++) expect(getTierParams(i).azimuthOffset - getTierParams(i - 1).azimuthOffset).toBeCloseTo(GOLDEN_ANGLE, 10);
  });
});

describe('branchHash', () => {
  it('同输入同输出、落在 [0, 1)、不同 salt 不同', () => {
    const v = branchHash(3, 2, 1);
    expect(v).toBe(branchHash(3, 2, 1));
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(1);
    expect(v).not.toBe(branchHash(3, 2, 2));
  });
});

describe('sampleBranchPoint', () => {
  it('along = 0 时在树干轴心', () => {
    const [x, y, z] = sampleBranchPoint(3, 2, 0);
    expect(x).toBeCloseTo(0, 10);
    expect(y).toBeCloseTo(getTierParams(3).y, 10);
    expect(z).toBeCloseTo(0, 10);
  });
  it('along = 1 的水平伸达在 [0.75, 1] × 层半径内，且因下垂低于层高度、降幅不超过 30° 的正切', () => {
    for (let tier = 0; tier < TIER_COUNT; tier++) {
      const { radius, branchCount, y } = getTierParams(tier);
      for (let j = 0; j < branchCount; j++) {
        const p = sampleBranchPoint(tier, j, 1);
        expect(r2(p)).toBeGreaterThanOrEqual(0.75 * radius - 1e-9);
        expect(r2(p)).toBeLessThanOrEqual(radius + 1e-9);
        expect(y - p[1]).toBeGreaterThan(0);
        expect(y - p[1]).toBeLessThanOrEqual(radius * Math.tan((30 * Math.PI) / 180) + 1e-9);
      }
    }
  });
  it('同一条枝是一条向外延伸的直线：along 越大水平距离越远', () => {
    let prev = 0;
    for (const s of [0, 0.25, 0.5, 0.75, 1]) {
      const d = r2(sampleBranchPoint(2, 1, s));
      expect(d).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = d;
    }
  });
});

describe('generateTreeParticles', () => {
  const N = 50000;
  const particles = generateTreeParticles(N, createSeededRandom(42));
  it('返回指定数量', () => expect(particles).toHaveLength(N));
  it('所有 branch / fill 粒子在树包围盒内', () => {
    for (const p of particles) if (p.kind !== 'trunk') {
      expect(p.position[1]).toBeGreaterThanOrEqual(-7 - 1e-9);
      expect(p.position[1]).toBeLessThanOrEqual(7 + 1e-9);
      expect(r2(p.position)).toBeLessThanOrEqual(TREE_BOUNDS_RADIUS + 1e-9);
    }
  });
  it('trunk 粒子在树干圆柱内', () => {
    for (const p of particles) if (p.kind === 'trunk') {
      expect(r2(p.position)).toBeLessThanOrEqual(0.35 + 1e-9);
      expect(p.position[1]).toBeGreaterThanOrEqual(-7 - 1e-9);
      expect(p.position[1]).toBeLessThanOrEqual(TRUNK_TOP_Y + 1e-9);
    }
  });
  it('底半（y < 0）的 branch 粒子数至少是顶 quarter（y > 3.5）的 3 倍', () => {
    let low = 0, high = 0;
    for (const p of particles) if (p.kind === 'branch') { if (p.position[1] < 0) low++; else if (p.position[1] > 3.5) high++; }
    expect(low).toBeGreaterThanOrEqual(3 * high);
  });
  it('alongBranch 在 10 个桶里均匀（每桶 10% ± 2%）', () => {
    const bins = new Array(10).fill(0);
    let n = 0;
    for (const p of particles) if (p.kind === 'branch') { bins[Math.min(9, Math.floor(p.alongBranch * 10))]++; n++; }
    for (const b of bins) { expect(b / n).toBeGreaterThan(0.08); expect(b / n).toBeLessThan(0.12); }
  });
  it('kind 比例 80 / 12 / 8（±2%）', () => {
    const c = { branch: 0, fill: 0, trunk: 0 };
    for (const p of particles) c[p.kind]++;
    expect(c.branch / N).toBeCloseTo(BRANCH_RATIO, 2);
    expect(c.fill / N).toBeCloseTo(FILL_RATIO, 2);
    expect(c.trunk / N).toBeCloseTo(TRUNK_RATIO, 2);
  });
  it('fill 粒子按体积均匀：下半高度的占 87.5% ± 2%', () => {
    let low = 0, n = 0;
    for (const p of particles) if (p.kind === 'fill') { n++; if (p.position[1] < 0) low++; }
    expect(low / n).toBeGreaterThan(0.855);
    expect(low / n).toBeLessThan(0.895);
  });
  it('非 branch 粒子的 alongBranch 为 0', () => {
    for (const p of particles) if (p.kind !== 'branch') expect(p.alongBranch).toBe(0);
  });
  it('注入同一个 random 输出完全一致', () => {
    expect(generateTreeParticles(1000, createSeededRandom(7))).toEqual(generateTreeParticles(1000, createSeededRandom(7)));
  });
});
