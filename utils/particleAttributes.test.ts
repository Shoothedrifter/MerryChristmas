import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createSeededRandom } from './seededRandom';
import { generateTreeParticles, type ParticleKind } from './particleDistribution';
import { buildTreePointAttributes, generateTreeParticleSource, generateTreePointAttributes, pickPaletteKey, type PaletteKey } from './particleAttributes';
import { CLASSIC } from './treeStyles';
import { VELVET_TREE_SHAPE, remapTreeY } from './treeShape';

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

describe('buildTreePointAttributes 的树形 remap（第四参 shape）', () => {
  const particles = generateTreeParticles(5000, createSeededRandom(42));
  const base = buildTreePointAttributes(particles, createSeededRandom(5));
  const shaped = buildTreePointAttributes(particles, createSeededRandom(5), CLASSIC.particles, VELVET_TREE_SHAPE);
  it('不给 shape 和 undefined 等价：四个数组逐位相同', () => {
    const viaUndefined = buildTreePointAttributes(particles, createSeededRandom(5), CLASSIC.particles, undefined);
    for (const k of ['position', 'aExplodeDir', 'aColor', 'aRandom'] as const) expect(viaUndefined[k], k).toEqual(base[k]);
  });
  it('position：y 走 remapTreeY、水平 × 1.034（按 Float32 精度）；全树 y 范围从 [−7, 7] 变成 [−6.868, ≈7.2]', () => {
    for (let i = 0; i < 500; i++) {
      const [x, y, z] = particles[i].position;
      expect(shaped.position[i * 3]).toBeCloseTo(new Float32Array([x * 1.034])[0], 6);
      expect(shaped.position[i * 3 + 1]).toBeCloseTo(remapTreeY(y, VELVET_TREE_SHAPE), 5);
      expect(shaped.position[i * 3 + 2]).toBeCloseTo(z * 1.034, 5);
    }
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < particles.length; i++) { minY = Math.min(minY, shaped.position[i * 3 + 1]); maxY = Math.max(maxY, shaped.position[i * 3 + 1]); }
    expect(minY).toBeGreaterThanOrEqual(-6.868 - 1e-5);
    expect(minY).toBeLessThan(-6.8);
    // 树干段整体压扁 ×0.55：默认粒子在 y < −2.5 的那一段，remap 后最高只到 −4.393 附近（粒子横向噪声让极值略越过）
    let baseMaxTrunk = -Infinity;
    for (let i = 0; i < particles.length; i++) if (particles[i].position[1] < -2.5) baseMaxTrunk = Math.max(baseMaxTrunk, shaped.position[i * 3 + 1]);
    expect(baseMaxTrunk).toBeLessThan(-4.393 + 0.01);
    expect(maxY).toBeGreaterThan(6.442);
  });
  it('aExplodeDir 用 remap 后的坐标算：和"先把 position 换成 shaped 再算"一致（长度仍在 [5, 15]）；颜色 / 相位和 base 相同（random 消耗不变）', () => {
    for (let i = 0; i < 500; i++) {
      const [x, y, z] = [shaped.position[i * 3], shaped.position[i * 3 + 1], shaped.position[i * 3 + 2]];
      // base 的 dist（长度）不变：方向按 remap 后的 (x, .2y, z) 归一化
      const len0 = Math.hypot(base.aExplodeDir[i * 3], base.aExplodeDir[i * 3 + 1], base.aExplodeDir[i * 3 + 2]);
      if (Math.hypot(x, z) >= 1e-6 * 1.034) {
        const l = Math.hypot(x, 0.2 * y, z);
        expect(shaped.aExplodeDir[i * 3]).toBeCloseTo((x / l) * len0, 5);
        expect(shaped.aExplodeDir[i * 3 + 1]).toBeCloseTo((0.2 * y / l) * len0, 5);
      }
      const len = Math.hypot(shaped.aExplodeDir[i * 3], shaped.aExplodeDir[i * 3 + 1], shaped.aExplodeDir[i * 3 + 2]);
      expect(len).toBeCloseTo(len0, 4);
    }
    expect(shaped.aColor).toEqual(base.aColor);
    expect(shaped.aRandom).toEqual(base.aRandom);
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
  it('generateTreeParticleSource：粒子和属性一次生成、同一个 random 连续喂（和 generateTreePointAttributes 逐字节相同），给 Scene 让 TreePoints 和 spark 星芒共用同一份粒子', () => {
    const src = generateTreeParticleSource(2000, 42, CLASSIC.particles, VELVET_TREE_SHAPE);
    const via = generateTreePointAttributes(2000, 42, CLASSIC.particles, VELVET_TREE_SHAPE);
    expect(src.particles).toHaveLength(2000);
    expect(src.attrs.position).toEqual(via.position);
    expect(src.attrs.aExplodeDir).toEqual(via.aExplodeDir);
    expect(src.attrs.aColor).toEqual(via.aColor);
    expect(src.attrs.aRandom).toEqual(via.aRandom);
    // 粒子位置经 shape remap 后就是 attrs.position
    expect(src.attrs.position[1]).toBeCloseTo(remapTreeY(src.particles[0].position[1], VELVET_TREE_SHAPE), 5);
    expect(generateTreeParticleSource(100, 42).attrs).toEqual(generateTreeParticleSource(100, 42, CLASSIC.particles, undefined).attrs);
  });
  it('第四参 shape 透传给 buildTreePointAttributes（TreePoints 的主粒子云走这条）：y 范围被压进 [−6.868, 7.2]、颜色 / 相位不变', () => {
    const a = generateTreePointAttributes(2000, 42);
    const b = generateTreePointAttributes(2000, 42, CLASSIC.particles, VELVET_TREE_SHAPE);
    let minY = Infinity;
    for (let i = 0; i < 2000; i++) minY = Math.min(minY, b.position[i * 3 + 1]);
    expect(minY).toBeGreaterThanOrEqual(-6.868 - 1e-5);
    expect(b.aColor).toEqual(a.aColor);
    expect(b.aRandom).toEqual(a.aRandom);
    expect(generateTreePointAttributes(100, 42, CLASSIC.particles, undefined).position).toEqual(a.position.slice(0, 300));
  });
});
