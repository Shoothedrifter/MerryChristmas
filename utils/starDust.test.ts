import { describe, expect, it } from 'vitest';
import { createSeededRandom } from './seededRandom';
import { TREE_BOUNDS_RADIUS } from './particleDistribution';
import { NEAR_Y_MAX, NEAR_Y_MIN, STAR_DUST_COUNT, STAR_DUST_LAYERS, buildStarDustAttributes } from './starDust';

describe('STAR_DUST_LAYERS', () => {
  it('三层 4000 / 1500 / 400，共 5900，所有亮度 < 1（不触发 bloom）', () => {
    expect(STAR_DUST_LAYERS.map((l) => l.count)).toEqual([4000, 1500, 400]);
    expect(STAR_DUST_COUNT).toBe(5900);
    for (const l of STAR_DUST_LAYERS) expect(l.brightness).toBeLessThan(1);
  });
  it('近层在树外，三层半径互不重叠（远/中在 r = 60 处相接，spec §5.5）', () => {
    expect(STAR_DUST_LAYERS[2].rMin).toBeGreaterThanOrEqual(TREE_BOUNDS_RADIUS + 1.5);
    expect(STAR_DUST_LAYERS[0].rMin).toBeGreaterThanOrEqual(STAR_DUST_LAYERS[1].rMax);
    expect(STAR_DUST_LAYERS[1].rMin).toBeGreaterThanOrEqual(STAR_DUST_LAYERS[2].rMax);
  });
});

describe('buildStarDustAttributes', () => {
  const a = buildStarDustAttributes(createSeededRandom(11));
  it('长度 5900 × 3，aLayer 按 0 / 1 / 2 排列，各 4000 / 1500 / 400', () => {
    expect(a.position).toHaveLength(STAR_DUST_COUNT * 3);
    expect(a.aLayer).toHaveLength(STAR_DUST_COUNT);
    expect(a.aLayer.filter((v) => v === 0)).toHaveLength(4000);
    expect(a.aLayer.filter((v) => v === 1)).toHaveLength(1500);
    expect(a.aLayer.filter((v) => v === 2)).toHaveLength(400);
    for (let i = 0; i < STAR_DUST_COUNT; i++) expect(a.aLayer[i]).toBe(i < 4000 ? 0 : i < 5500 ? 1 : 2);
  });
  it('远、中两层在球壳内：r ∈ [rMin, rMax]', () => {
    for (let i = 0; i < 5500; i++) {
      const l = STAR_DUST_LAYERS[a.aLayer[i]];
      const r = Math.hypot(a.position[i * 3], a.position[i * 3 + 1], a.position[i * 3 + 2]);
      expect(r).toBeGreaterThanOrEqual(l.rMin - 1e-9);
      expect(r).toBeLessThanOrEqual(l.rMax + 1e-9);
    }
  });
  it('近层在圆柱内：hypot(x, z) ∈ [8, 16]，y ∈ [−8, 8]', () => {
    for (let i = 5500; i < 5900; i++) {
      const [x, y, z] = [a.position[i * 3], a.position[i * 3 + 1], a.position[i * 3 + 2]];
      expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(8 - 1e-9);
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(16 + 1e-9);
      expect(y).toBeGreaterThanOrEqual(NEAR_Y_MIN - 1e-9);
      expect(y).toBeLessThanOrEqual(NEAR_Y_MAX + 1e-9);
    }
  });
  it('aRandom ∈ [0, 1)', () => {
    expect(a.aRandom).toHaveLength(STAR_DUST_COUNT * 2);
    for (const v of a.aRandom) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
  it('确定性', () => expect(Array.from(buildStarDustAttributes(createSeededRandom(11)).position)).toEqual(Array.from(a.position)));
});
