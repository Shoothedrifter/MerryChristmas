import { describe, expect, it } from 'vitest';
import { Color } from 'three';
import { buildTreePointAttributes } from './particleAttributes';
import { TRUNK_TOP_Y, TREE_TOP_Y } from './particleDistribution';
import { TREE_BASE_Y } from './ornaments';
import { createSeededRandom } from './seededRandom';
import { cloudRadius, generateLightStringParticles, lightStringPalette } from './lightStrings';

const r2 = (p: readonly [number, number, number]) => Math.hypot(p[0], p[2]);
const LIGHTS = { color: '#FFF4E0', count: 500, turns: 7, brightness: [0.5, 0.9] as const, size: 5 };

describe('cloudRadius', () => {
  it('枝区 = 枝层半径：y = 0 → 5.5 × (1 − 2.5/8.8) + 0.3', () => {
    expect(cloudRadius(0)).toBeCloseTo(5.5 * (1 - 2.5 / 8.8) + 0.3, 10);
  });
  it('树干区落到 fill 圆锥公式、不是底层枝梢的 5.8：y = −4 → 5.8 × (1 − 3/14) × 0.9 ≈ 4.10', () => {
    expect(cloudRadius(-4)).toBeCloseTo(5.8 * (1 - 3 / 14) * 0.9, 10);
    expect(cloudRadius(-4)).toBeLessThan(5);
  });
  it('树尖 y = 6.3 → 0.3', () => expect(cloudRadius(TREE_TOP_Y)).toBeCloseTo(0.3, 10));
});

describe('generateLightStringParticles', () => {
  const pts = generateLightStringParticles(500, 42, 7);
  it('count 个点、全是 branch', () => {
    expect(pts).toHaveLength(500);
    for (const p of pts) expect(p.kind).toBe('branch');
  });
  it('贴粒子云表面：每个点到树轴的距离在 cloudRadius(y) × [0.85, 1.0] ± 0.6 内（三轴抖动 0.25√2 + 高度差 × 斜率）', () => {
    let checked = 0;
    for (const p of pts) {
      // TRUNK_TOP_Y 两侧 0.3 内跳过：cloudRadius 在这里从 fill 圆锥的 3.55 跳到最底层枝梢的 5.8（粒子云的真实形状），
      // 采样点在枝区、抖动后落到树干区时期望半径突降，±0.6 兜不住。这一带只占约 4% 的高度
      if (Math.abs(p.position[1] - TRUNK_TOP_Y) < 0.3) continue;
      checked++;
      const r = r2(p.position);
      const c = cloudRadius(p.position[1]);
      expect(r).toBeGreaterThanOrEqual(c * 0.85 - 0.6 - 1e-9);
      expect(r).toBeLessThanOrEqual(c + 0.6 + 1e-9);
    }
    expect(checked).toBeGreaterThan(450);
  });
  it('树干区（y < −2.5）至少 50 个点，到轴距离中位数 < 4.5（clamp 坑会给出 ≈ 5.3）', () => {
    const trunk = pts.filter((p) => p.position[1] < TRUNK_TOP_Y);
    expect(trunk.length).toBeGreaterThan(50);
    const rs = trunk.map((p) => r2(p.position)).sort((a, b) => a - b);
    expect(rs[Math.floor(rs.length / 2)]).toBeLessThan(4.5);
  });
  it('y 在 [TREE_BASE_Y + 1.4, TREE_TOP_Y + 0.3] 内：避开礼物区、不超树尖', () => {
    for (const p of pts) {
      expect(p.position[1]).toBeGreaterThanOrEqual(TREE_BASE_Y + 1.4);
      expect(p.position[1]).toBeLessThanOrEqual(TREE_TOP_Y + 0.3);
    }
  });
  it('确定性：同 seed 同输出；seed 为 undefined 不抛错', () => {
    expect(generateLightStringParticles(500, 42, 7)).toEqual(pts);
    expect(() => generateLightStringParticles(10, undefined, 7)).not.toThrow();
  });
});

describe('lightStringPalette', () => {
  it('六个 key 全 = lights.color，brightness = lights.brightness，trunk = 1', () => {
    const p = lightStringPalette(LIGHTS);
    expect(p.palette).toEqual({ deepGreen: '#FFF4E0', green: '#FFF4E0', gold: '#FFF4E0', warmWhite: '#FFF4E0', trunk: '#FFF4E0', fillGreen: '#FFF4E0' });
    expect(p.brightness).toEqual({ min: 0.5, max: 0.9, trunk: 1 });
  });
  it('喂给 buildTreePointAttributes → aColor 全是同色 × [0.5, 0.9]', () => {
    const { aColor } = buildTreePointAttributes(generateLightStringParticles(200, 3, 7), createSeededRandom(1), lightStringPalette(LIGHTS));
    const c = new Color('#FFF4E0');
    for (let i = 0; i < 200; i++) {
      const r = aColor[i * 3], g = aColor[i * 3 + 1];
      expect(r / g).toBeCloseTo(c.r / c.g, 5);
      expect(r).toBeGreaterThanOrEqual(c.r * 0.5 - 1e-6);
      expect(r).toBeLessThanOrEqual(c.r * 0.9 + 1e-6);
    }
  });
});
