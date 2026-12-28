import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createSeededRandom } from './seededRandom';
import { generateTreeParticles, type ParticleKind } from './particleDistribution';
import { buildTreePointAttributes, generateTreePointAttributes, pickPaletteKey, type PaletteKey } from './particleAttributes';
import { CLASSIC } from './treeStyles';

const N = 20000;
const tally = (kind: ParticleKind, along: number) => {
  const r = createSeededRandom(1);
  const c: Record<PaletteKey, number> = { deepGreen: 0, green: 0, gold: 0, warmWhite: 0, trunk: 0, fillGreen: 0 };
  for (let i = 0; i < N; i++) c[pickPaletteKey(kind, along, r)]++;
  return c;
};
const goldShare = (c: Record<PaletteKey, number>) => (c.gold + c.warmWhite) / N;

describe('generateTreePointAttributes', () => {
  it('同一棵记忆树独立加载时，粒子位置、颜色、散开方向和动画相位都一致', () => {
    const first = generateTreePointAttributes(32, 0);
    expect(generateTreePointAttributes(32, 0)).toEqual(first);
  });

  it('不同种子生成各自的粒子布局与动画', () => {
    const first = generateTreePointAttributes(32, 42);
    const second = generateTreePointAttributes(32, 43);
    expect(second.position).not.toEqual(first.position);
    expect(second.aColor).not.toEqual(first.aColor);
    expect(second.aExplodeDir).not.toEqual(first.aExplodeDir);
    expect(second.aRandom).not.toEqual(first.aRandom);
  });

  it('首页未提供种子时每次仍生成随机布局', () => {
    expect(generateTreePointAttributes(32).position).not.toEqual(generateTreePointAttributes(32).position);
  });
});

describe('pickPaletteKey', () => {
  it('trunk / fill 恒为对应色', () => {
    const r = createSeededRandom(2);
    for (let i = 0; i < 100; i++) {
      expect(pickPaletteKey('trunk', r(), r)).toBe('trunk');
      expect(pickPaletteKey('fill', r(), r)).toBe('fillGreen');
    }
  });
  it('树干侧（along = 0）金色 + 暖白占 10% ± 2%', () => { const s = goldShare(tally('branch', 0)); expect(s).toBeGreaterThan(0.08); expect(s).toBeLessThan(0.12); });
  it('枝中（along = 0.5）金色 + 暖白占 25% ± 2%', () => { const s = goldShare(tally('branch', 0.5)); expect(s).toBeGreaterThan(0.23); expect(s).toBeLessThan(0.27); });
  it('枝梢（along = 1）金色 + 暖白占 40% ± 2%', () => { const s = goldShare(tally('branch', 1)); expect(s).toBeGreaterThan(0.38); expect(s).toBeLessThan(0.42); });
  it('金色组里金占 70% ± 5%，绿色组里深绿占 75% ± 5%', () => {
    const c = tally('branch', 1);
    expect(c.gold / (c.gold + c.warmWhite)).toBeGreaterThan(0.65);
    expect(c.gold / (c.gold + c.warmWhite)).toBeLessThan(0.75);
    expect(c.deepGreen / (c.deepGreen + c.green)).toBeGreaterThan(0.7);
    expect(c.deepGreen / (c.deepGreen + c.green)).toBeLessThan(0.8);
  });
});

describe('buildTreePointAttributes', () => {
  const particles = generateTreeParticles(50000, createSeededRandom(42));
  const attrs = buildTreePointAttributes(particles, createSeededRandom(1));
  it('四个数组的长度分别是 count×3 / 3 / 3 / 4', () => {
    expect(attrs.position).toHaveLength(150000);
    expect(attrs.aExplodeDir).toHaveLength(150000);
    expect(attrs.aColor).toHaveLength(150000);
    expect(attrs.aRandom).toHaveLength(200000);
  });
  it('position 原样拷贝（按 Float32 精度）', () => {
    for (let i = 0; i < 10; i++) expect(Array.from(attrs.position.slice(i * 3, i * 3 + 3))).toEqual(Array.from(new Float32Array(particles[i].position)));
  });
  it('每个 aExplodeDir 的长度在 [5, 15]', () => {
    for (let i = 0; i < 50000; i++) {
      const len = Math.hypot(attrs.aExplodeDir[i * 3], attrs.aExplodeDir[i * 3 + 1], attrs.aExplodeDir[i * 3 + 2]);
      expect(len).toBeGreaterThanOrEqual(5 - 1e-6);
      expect(len).toBeLessThanOrEqual(15 + 1e-6);
    }
  });
  it('离轴心 ≥ 1 的粒子散开方向以径向为主（水平分量 ≥ 0.5）', () => {
    for (let i = 0; i < 50000; i++) {
      const [x, , z] = [attrs.position[i * 3], attrs.position[i * 3 + 1], attrs.position[i * 3 + 2]];
      if (Math.hypot(x, z) < 1) continue;
      const len = Math.hypot(attrs.aExplodeDir[i * 3], attrs.aExplodeDir[i * 3 + 1], attrs.aExplodeDir[i * 3 + 2]);
      expect(Math.hypot(attrs.aExplodeDir[i * 3], attrs.aExplodeDir[i * 3 + 2]) / len).toBeGreaterThanOrEqual(0.5);
    }
  });
  it('位于轴心的粒子也有 [5, 15] 长度的散开方向', () => {
    const a = buildTreePointAttributes([{ position: [0, 0, 0], alongBranch: 0, kind: 'fill' }], createSeededRandom(3));
    const len = Math.hypot(a.aExplodeDir[0], a.aExplodeDir[1], a.aExplodeDir[2]);
    expect(len).toBeGreaterThanOrEqual(5 - 1e-6);
    expect(len).toBeLessThanOrEqual(15 + 1e-6);
  });
  it('aRandom：x、y ∈ [0, 1)，z ∈ [0.5, 1.5]，w ∈ [0, 1)', () => {
    for (let i = 0; i < 50000; i++) {
      const [x, y, z, w] = [attrs.aRandom[i * 4], attrs.aRandom[i * 4 + 1], attrs.aRandom[i * 4 + 2], attrs.aRandom[i * 4 + 3]];
      for (const v of [x, y, w]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
      expect(z).toBeGreaterThanOrEqual(0.5); expect(z).toBeLessThan(1.5);
    }
  });
  it('aColor 非负且不超过基色最大分量 × 1.4（线性空间）', () => {
    const maxBase = Math.max(...Object.values(CLASSIC.particles.palette).map((h) => Math.max(...new THREE.Color(h).toArray())));
    for (const v of attrs.aColor) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(maxBase * CLASSIC.particles.brightness.max + 1e-6); }
  });
  it('trunk 粒子的颜色 = 树干色 × 0.7（线性空间）', () => {
    const a = buildTreePointAttributes([{ position: [0, -5, 0], alongBranch: 0, kind: 'trunk' }], createSeededRandom(3));
    const expected = new THREE.Color(CLASSIC.particles.palette.trunk).multiplyScalar(CLASSIC.particles.brightness.trunk).toArray();
    for (let k = 0; k < 3; k++) expect(a.aColor[k]).toBeCloseTo(expected[k], 6);
  });
  it('确定性', () => {
    expect(Array.from(buildTreePointAttributes(particles.slice(0, 500), createSeededRandom(9)).aExplodeDir))
      .toEqual(Array.from(buildTreePointAttributes(particles.slice(0, 500), createSeededRandom(9)).aExplodeDir));
  });
});

describe('按风格给调色板', () => {
  const r = createSeededRandom(7);
  it('sparkle 概率归零：branch 粒子永远不出现 gold / warmWhite', () => {
    const style = { ...CLASSIC.particles, sparkle: { from: 0, to: 0, goldShare: 0.7 } };
    for (let i = 0; i < 500; i++) expect(['gold', 'warmWhite']).not.toContain(pickPaletteKey('branch', r(), r, style));
  });
  it('greenShare = 0：非点缀的 branch 粒子永远是 green', () => {
    const style = { ...CLASSIC.particles, sparkle: { from: 0, to: 0, goldShare: 0.7 }, greenShare: 0 };
    for (let i = 0; i < 500; i++) expect(pickPaletteKey('branch', r(), r, style)).toBe('green');
  });
  it('palette 全红：aColor 的 g / b 分量全为 0', () => {
    const red = { ...CLASSIC.particles, palette: { ...CLASSIC.particles.palette, deepGreen: '#ff0000', green: '#ff0000', gold: '#ff0000', warmWhite: '#ff0000', trunk: '#ff0000', fillGreen: '#ff0000' } };
    const attrs = buildTreePointAttributes(generateTreeParticles(200, createSeededRandom(1)), createSeededRandom(2), red);
    for (let i = 0; i < attrs.aColor.length; i += 3) { expect(attrs.aColor[i + 1]).toBe(0); expect(attrs.aColor[i + 2]).toBe(0); }
  });
  it('默认参数就是 CLASSIC.particles', () => {
    const a = generateTreePointAttributes(100, 42);
    const b = generateTreePointAttributes(100, 42, CLASSIC.particles);
    expect(a.aColor).toEqual(b.aColor);
  });
});
