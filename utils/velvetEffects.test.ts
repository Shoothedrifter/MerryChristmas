import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { generateTreeParticles, type TreeParticle } from './particleDistribution';
import { EXPLODE_MAX, EXPLODE_MIN, PARTICLE_COUNT } from './particleConstants';
import { createSeededRandom } from './seededRandom';
import { VELVET_TREE_SHAPE, remapTreePoint } from './treeShape';
import { generateTreeParticleSource, type TreeParticleSource } from './particleAttributes';
import { PINK_VELVET } from './treeStyles';
import {
  generateVelvetFlares, generateVelvetGroundGlow, generateVelvetLights, generateVelvetPoints, generateVelvetRibbon,
  srgbToLinear, velvetLocal, type VelvetPoint,
} from './velvetEffects';
import { velvetStarHaloPoints } from './velvetStarGeometry';

// 原型 docs/Pink_Velvet_Handoff/targets/Pink_Velvet.html L207–217、L283–292 的公式在下面独立转录一遍核对，不引用实现里的常量
const TAU = Math.PI * 2;
const lin = (c: readonly number[]): [number, number, number] => [srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2])];
// 从线性反推 sRGB，核对"输出 = 公式的 sRGB 值线性化"（往返误差 ~1e-15，比对用 1e-9）
const unlin = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 9);
const expectPos = (p: readonly [number, number, number], q: readonly [number, number, number]) => {
  close(p[0], q[0]);
  close(p[1], q[1]);
  close(p[2], q[2]);
};
// 带计数的随机源：核"消耗次数固定"
const counting = (seed: number) => {
  const r = createSeededRandom(seed);
  let n = 0;
  const f = () => { n++; return r(); };
  return { f, count: () => n };
};
const ALL_ON = { ribbon: true, flares: true, groundGlow: true, lightHalo: true, starHalo: true };
const explodeOk = (p: VelvetPoint) => {
  const len = Math.hypot(...p.explodeDir);
  expect(len).toBeGreaterThanOrEqual(EXPLODE_MIN - 1e-9);
  expect(len).toBeLessThanOrEqual(EXPLODE_MAX + 1e-9);
  // 径向为主、竖直分量压到 0.2 倍：方向 ≈ [x, .2y, z] 归一化（轴心上的点随便给个水平方向）
  const [x, y, z] = p.position;
  if (Math.hypot(x, z) >= 1e-6) {
    const l = Math.hypot(x, 0.2 * y, z);
    close(p.explodeDir[0] / len, x / l);
    close(p.explodeDir[1] / len, (0.2 * y) / l);
    close(p.explodeDir[2] / len, z / l);
  }
};

describe('velvetLocal / srgbToLinear', () => {
  it('velvetLocal = [11x, −7 + 11(y + .685), 11z]：原型地平线 y −.685 → 树局部 −7（group 下移 2 后 = 世界 −9 的地板），顶星 y .679 → 6.664', () => {
    expect(velvetLocal([0, -0.685, 0])).toEqual([0, -7, 0]);
    expect(velvetLocal([0.685, 0.685, 0.685])).toEqual([7.535, 8.07, 7.535]);
    expectPos(velvetLocal([0, 0.679, 0]), [0, 8.004, 0]); // 顶星 html y .679 → 树局部 8.004 → group 下移 2 后世界 6.004 ≈ TopStar 的 (0, 6, 0)
    expectPos(velvetLocal([-0.5, 0, 0.25]), [-5.5, 0.535, 2.75]);
  });
  it('sRGB → 线性：0 → 0、1 → 1、.04045 处连续、和 THREE.Color.setRGB(…, SRGBColorSpace) 一致、线性值 ≤ sRGB 值', () => {
    expect(srgbToLinear(0)).toBe(0);
    expect(srgbToLinear(1)).toBe(1);
    expect(Math.abs(srgbToLinear(0.04045) - 0.04045 / 12.92)).toBeLessThan(1e-12);
    expect(srgbToLinear(0.5)).toBeCloseTo(0.21404114, 6);
    const c = new THREE.Color();
    for (let i = 0; i <= 100; i++) {
      const s = i / 100;
      c.setRGB(s, s, s, THREE.SRGBColorSpace);
      expect(Math.abs(srgbToLinear(s) - c.r), `s=${s}`).toBeLessThan(1e-9);
      if (i > 0 && i < 100) expect(srgbToLinear(s), `s=${s}`).toBeLessThan(s);
      else expect(srgbToLinear(s)).toBe(s);
    }
  });
});

describe('generateVelvetRibbon', () => {
  const at = (i: number): [number, number, number] => {
    const u = (i % 2300) / 2300, a = u * TAU * 5 + (i >= 2300 ? Math.PI : 0) + 0.3, r = 0.032 + 0.56 * u;
    return velvetLocal([r * Math.sin(a), 0.558 - 1.167 * u, r * Math.cos(a)]);
  };
  it('8050 个 = 4600 主体 + 1150 粉晕（每 4 个一个）+ 2300 碎光（每 2 个一个），全是 kind 4；按生成顺序 主体 → [粉晕] → [碎光]', () => {
    const pts = generateVelvetRibbon(createSeededRandom(7));
    expect(pts).toHaveLength(8050);
    expect(pts.every((p) => p.kind === 4)).toBe(true);
    let k = 0;
    for (let i = 0; i < 4600; i++) {
      const main = pts[k++];
      expect(main.size).toBeGreaterThanOrEqual(0.002);
      expect(main.size).toBeLessThan(0.0055);
      if (i % 4 === 0) {
        const halo = pts[k++];
        expect(halo.size).toBe(0.037);
        expectPos(halo.position, main.position);
      }
      if (i % 2 === 0) {
        const shard = pts[k++];
        expect(shard.size).toBeGreaterThanOrEqual(0.001);
        expect(shard.size).toBeLessThan(0.004);
        // 碎光在主体附近抖动 ±.0135（html）= ±.1485（项目）
        const d = Math.hypot(shard.position[0] - main.position[0], shard.position[1] - main.position[1], shard.position[2] - main.position[2]);
        expect(d).toBeLessThanOrEqual(0.1485 * Math.sqrt(3) + 1e-9);
      }
    }
    expect(k).toBe(8050);
    for (const p of pts) explodeOk(p);
  });
  it('两股的端点：i = 0 → local([.032·sin .3, .558, .032·cos .3])；i = 2299（u = 2299/2300）→ 第一股末端；i = 2300 → 第二股起点（相位差 π）；i = 4599 → 第二股末端', () => {
    const pts = generateVelvetRibbon(createSeededRandom(7));
    expectPos(pts[0].position, at(0));
    close(pts[0].position[0], 0.352 * Math.sin(0.3));
    close(pts[0].position[1], -7 + 11 * 1.243);
    close(pts[0].position[2], 0.352 * Math.cos(0.3));
    // 0..2298：主体 2299 + 粉晕 575 + 碎光 1150 = 4024 → 索引 4024 是 i = 2299 的主体
    expectPos(pts[4024].position, at(2299));
    close(pts[4024].position[1], -7 + 11 * (0.558 - 1.167 * (2299 / 2300) + 0.685));
    expectPos(pts[4025].position, at(2300));
    expectPos(pts[8049].position, at(4599));
    // 第一股末端离轴 r = (.032 + .56·2299/2300)·11 ≈ 6.51：两条股从 .352 铺到 6.51，绕 5 圈、纵向从 6.673 落到 local(.558 − 1.167) = −6.16
    expect(Math.hypot(pts[4024].position[0], pts[4024].position[2])).toBeCloseTo((0.032 + 0.56 * (2299 / 2300)) * 11, 9);
    close(pts[8049].position[1], -7 + 11 * (0.558 - 1.167 * (2299 / 2300) + 0.685));
  });
  it('颜色：主体 = linear([1,.62,.8]·m)，m = (.44 + .92·rand)·f ∈ [.136, 1.238]；粉晕 = linear([1,.39,.58]·f·.22)；碎光 = linear([.81,.91,1]·(.16 + .68·rand))', () => {
    const pts = generateVelvetRibbon(createSeededRandom(7));
    let k = 0;
    for (let i = 0; i < 4600; i++) {
      const u = (i % 2300) / 2300, a = u * TAU * 5 + (i >= 2300 ? Math.PI : 0) + 0.3;
      const f = 0.61 + 0.3 * Math.cos(a - 1.3);
      const main = pts[k++];
      const m = unlin(main.color[0]); // 线性的 r 分量反推回 sRGB 的乘数
      expect(m).toBeGreaterThanOrEqual(0.136 - 1e-9);
      expect(m).toBeLessThanOrEqual(1.238 + 1e-9);
      close(main.color[1], srgbToLinear(0.62 * m));
      close(main.color[2], srgbToLinear(0.8 * m));
      // m 可以 > 1（原型里这些点被裁成白），sRGB EOTF 外推到 1.2376 给 1.63——项目里交给 ACES 压，所以上界放到 1.65
      for (const c of main.color) { expect(c).toBeGreaterThanOrEqual(0); expect(c).toBeLessThanOrEqual(1.65); }
      if (i % 4 === 0) {
        const halo = pts[k++];
        const h = f * 0.22;
        expect(halo.color[0]).toBeCloseTo(srgbToLinear(h), 9);
        expect(halo.color).toEqual(lin([h, 0.39 * h, 0.58 * h]));
      }
      if (i % 2 === 0) {
        const shard = pts[k++];
        const s = unlin(shard.color[2]); // 线性的 b 分量 = linear(s) → 反推
        expect(s).toBeGreaterThanOrEqual(0.16 - 1e-9);
        expect(s).toBeLessThanOrEqual(0.84 + 1e-9);
        close(shard.color[0], srgbToLinear(0.81 * s));
        close(shard.color[1], srgbToLinear(0.91 * s));
      }
    }
  });
  it('同 seed 逐项相等、不同 seed 不同；不同 seed 消耗的随机数次数相同', () => {
    expect(generateVelvetRibbon(createSeededRandom(7))).toStrictEqual(generateVelvetRibbon(createSeededRandom(7)));
    expect(generateVelvetRibbon(createSeededRandom(7))).not.toEqual(generateVelvetRibbon(createSeededRandom(8)));
    const a = counting(1), b = counting(999);
    generateVelvetRibbon(a.f);
    generateVelvetRibbon(b.f);
    expect(a.count()).toBe(b.count());
    // 每个点固定 3 次（相位 / 散开方位 / 散开距离）+ 主体 2 次（颜色 / 粒径）+ 碎光 5 次（三轴抖动 / 颜色 / 粒径）
    expect(a.count()).toBe(8050 * 3 + 4600 * 2 + 2300 * 5);
  });
});

describe('generateVelvetLights', () => {
  const at = (i: number): [number, number, number] => {
    const u = i / 360, a = u * 7 * TAU, r = 0.03 + 0.48 * u;
    return velvetLocal([r * Math.sin(a), 0.524 - 1.08 * u + 0.012 * Math.sin(5 * a), r * Math.cos(a)]);
  };
  it('720 = 360 × (亮核 r .005 [.82,.92,1] + 暗晕 r .03 [.094,.14,.21])，kind 1；螺旋 a = u·7·2π、r = .03 + .48u，核和晕同位', () => {
    const pts = generateVelvetLights(createSeededRandom(11));
    expect(pts).toHaveLength(720);
    expect(pts.every((p) => p.kind === 1)).toBe(true);
    for (const i of [0, 1, 47, 180, 359]) {
      const [core, halo] = [pts[2 * i], pts[2 * i + 1]];
      expectPos(core.position, at(i));
      expectPos(halo.position, at(i));
      expect(core.size).toBe(0.005);
      expect(halo.size).toBe(0.03);
      expect(core.color).toEqual(lin([0.82, 0.92, 1]));
      expect(halo.color).toEqual(lin([0.094, 0.14, 0.21]));
      explodeOk(core);
      explodeOk(halo);
    }
    // i = 0：r = .03 → 水平离轴 .33、y = local(.524) = 6.299
    close(pts[0].position[0], 0);
    close(pts[0].position[2], 0.33);
    close(pts[0].position[1], -7 + 11 * 1.209);
    // i = 180：u = .5 → a = 7π，r = .27 → [0, local(.524 − .54), −.27·11]
    expectPos(pts[360].position, [0, -7 + 11 * (0.524 - 0.54 + 0.685), -2.97]);
    for (const p of pts) for (const c of p.color) { expect(c).toBeGreaterThanOrEqual(0); expect(c).toBeLessThanOrEqual(1.3); }
  });
  it('同 seed 逐项相等、不同 seed 不同；消耗次数固定', () => {
    expect(generateVelvetLights(createSeededRandom(11))).toStrictEqual(generateVelvetLights(createSeededRandom(11)));
    expect(generateVelvetLights(createSeededRandom(11))).not.toEqual(generateVelvetLights(createSeededRandom(12)));
    const a = counting(1), b = counting(999);
    generateVelvetLights(a.f);
    generateVelvetLights(b.f);
    expect(a.count()).toBe(b.count());
    expect(a.count()).toBe(720 * 3);
  });
});

describe('generateVelvetGroundGlow', () => {
  it('960 个 kind 1：y 在 local 后 [−7.033, −6.923]、水平半径 ≤ .64·11 = 7.04、r .001–.004、颜色 = linear([1,.67,.79]·rand³·.7)', () => {
    const pts = generateVelvetGroundGlow(createSeededRandom(5));
    expect(pts).toHaveLength(960);
    let maxR = 0;
    for (const p of pts) {
      expect(p.kind).toBe(1);
      expect(p.position[1]).toBeGreaterThanOrEqual(-7.033 - 1e-9);
      expect(p.position[1]).toBeLessThanOrEqual(-6.923 + 1e-9);
      const r = Math.hypot(p.position[0], p.position[2]);
      maxR = Math.max(maxR, r);
      expect(r).toBeLessThanOrEqual(7.04 + 1e-9);
      expect(p.size).toBeGreaterThanOrEqual(0.001);
      expect(p.size).toBeLessThan(0.004);
      const m = unlin(p.color[0]); // rand³·.7
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThanOrEqual(0.7 + 1e-9);
      close(p.color[1], srgbToLinear(0.67 * m));
      close(p.color[2], srgbToLinear(0.79 * m));
      explodeOk(p);
    }
    expect(maxR).toBeGreaterThan(6.5); // 真的铺到外圈，不是都挤在轴心
  });
  it('同 seed 逐项相等、不同 seed 不同；消耗次数固定', () => {
    expect(generateVelvetGroundGlow(createSeededRandom(5))).toStrictEqual(generateVelvetGroundGlow(createSeededRandom(5)));
    expect(generateVelvetGroundGlow(createSeededRandom(5))).not.toEqual(generateVelvetGroundGlow(createSeededRandom(6)));
    const a = counting(1), b = counting(999);
    generateVelvetGroundGlow(a.f);
    generateVelvetGroundGlow(b.f);
    expect(a.count()).toBe(b.count());
    expect(a.count()).toBe(960 * 8);
  });
});

describe('generateVelvetFlares', () => {
  const GOLD = lin([0xf9 / 255, 0xac / 255, 0xc9 / 255].map((c) => c * 0.85));
  const WARM = lin([1, 0xf5 / 255, 0xf8 / 255].map((c) => c * 0.85));
  it('不给树身粒子：324 = 162 × (核心 r .007 [1,.8,.63] + 晕 r .048–.095 [.5,.27,.34])，kind 2，核和晕同位；每第 0/4/8… 组亮度 ×.44', () => {
    const pts = generateVelvetFlares(createSeededRandom(3));
    expect(pts).toHaveLength(324);
    expect(pts.every((p) => p.kind === 2)).toBe(true);
    for (let i = 0; i < 162; i++) {
      const l = i % 4 ? 1 : 0.44;
      const [core, halo] = [pts[2 * i], pts[2 * i + 1]];
      expectPos(core.position, halo.position);
      expect(core.size).toBe(0.007);
      expect(halo.size).toBeGreaterThanOrEqual(0.048);
      expect(halo.size).toBeLessThan(0.095);
      expect(core.color).toEqual(lin([1 * l, 0.8 * l, 0.63 * l]));
      expect(halo.color).toEqual(lin([0.5 * l, 0.27 * l, 0.34 * l]));
      // y = local(.527 − u·.993) = 6.332 − 10.923u ∈ (−4.591, 6.332]；水平半径 = u·(.30 + .228·rand)·11 ≤ u·.528·11
      const [x, y, z] = core.position;
      expect(y).toBeLessThanOrEqual(6.332 + 1e-9);
      expect(y).toBeGreaterThan(-4.591);
      const u = (6.332 - y) / (0.993 * 11);
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(u * 0.528 * 11 + 1e-9);
      explodeOk(core);
    }
  });
  it('给树身粒子源（TreePoints 实际渲染的那份 particles + attrs）：324 + spark 星芒，星芒和它所在的粒子共用散开向量 / 相位 / 颜色——位置 = attrs.position、explodeDir = attrs.aExplodeDir、phase = aRandom.w、color = attrs.aColor × .85（散开时才会跟粒子云一起弹开）', () => {
    const source = generateTreeParticleSource(4000, 42, PINK_VELVET.particles, VELVET_TREE_SHAPE);
    const pts = generateVelvetFlares(createSeededRandom(3), source);
    expect(pts.length).toBeGreaterThan(324);
    expect(pts.slice(0, 324)).toStrictEqual(generateVelvetFlares(createSeededRandom(3)));
    const { attrs, particles } = source;
    const indexOf = new Map<string, number>();
    for (let i = 0; i < particles.length; i++) indexOf.set(`${attrs.position[i * 3]},${attrs.position[i * 3 + 1]},${attrs.position[i * 3 + 2]}`, i);
    for (const p of pts.slice(324)) {
      expect(p.kind).toBe(2);
      const i = indexOf.get(p.position.join(','));
      expect(i, `星芒 (${p.position}) 不在任何粒子上`).toBeDefined();
      expect(particles[i!].kind).toBe('branch');
      expect(p.explodeDir).toEqual([attrs.aExplodeDir[i! * 3], attrs.aExplodeDir[i! * 3 + 1], attrs.aExplodeDir[i! * 3 + 2]]);
      expect(p.phase).toBe(attrs.aRandom[i! * 4 + 3]);
      expect(p.color).toEqual([attrs.aColor[i! * 3] * 0.85, attrs.aColor[i! * 3 + 1] * 0.85, attrs.aColor[i! * 3 + 2] * 0.85]);
      expect(p.size).toBeGreaterThanOrEqual(0.012);
      expect(p.size).toBeLessThan(0.033);
    }
  });
  it('不给树身粒子源：只有 162 组的 324 个', () => {
    expect(generateVelvetFlares(createSeededRandom(3))).toHaveLength(324);
  });
  it('同 seed 逐项相等、不同 seed 不同；消耗次数 = 固定部分 + 4 × 粒子数（每个粒子固定抽 4 次判 spark / 出星芒 / 色 / 大小；星芒本身不再抽——散开向量 / 相位 / 颜色都来自粒子）', () => {
    const sourceA = generateTreeParticleSource(3000, 1, PINK_VELVET.particles, VELVET_TREE_SHAPE);
    const sourceB = generateTreeParticleSource(3000, 2, PINK_VELVET.particles, VELVET_TREE_SHAPE);
    expect(generateVelvetFlares(createSeededRandom(3), sourceA)).toStrictEqual(generateVelvetFlares(createSeededRandom(3), sourceA));
    expect(generateVelvetFlares(createSeededRandom(3))).not.toEqual(generateVelvetFlares(createSeededRandom(4)));
    const FIXED = 162 * 10; // 每组：u / a / r 的 rand 3 次 + 核心 3 次 + 晕的粒径 1 次 + 晕 3 次
    const a = counting(10), b = counting(20), c = counting(30);
    generateVelvetFlares(a.f, sourceA);
    generateVelvetFlares(b.f, sourceB);
    generateVelvetFlares(c.f);
    expect(a.count()).toBe(FIXED + 3000 * 4);
    expect(b.count()).toBe(FIXED + 3000 * 4);
    expect(c.count()).toBe(FIXED);
  });
});

describe('generateVelvetPoints', () => {
  // 各组的固定条数（树身 spark 星芒按种子浮动）：光带 8050 / 灯 720 / 地面 960 / 固定星芒 324 / 顶星晕盘 2
  const FIXED = 8050 + 720 + 960 + 324;
  it('同 seed 逐项相等、不同 seed 不同；五组都在（kind 1 / 2 / 4 / 5）', () => {
    const a = generateVelvetPoints(2198), b = generateVelvetPoints(2198), c = generateVelvetPoints(2199);
    expect(a).toStrictEqual(b);
    expect(a).not.toEqual(c);
    expect(new Set(a.map((p) => p.kind))).toEqual(new Set([1, 2, 4, 5]));
    // 8050 光带 + 720 灯 + 960 地面 + 324 固定星芒 + 2 顶星晕盘；不给主粒子云就没有树身 spark 星芒（下一条例）
    expect(a.length).toBe(FIXED + 2);
    expect(a.slice(0, 8050)).toStrictEqual(generateVelvetRibbon(createSeededRandom(2198 ^ 0x9e3779b9)));
    for (const p of a) for (const v of [...p.color, ...p.position, ...p.explodeDir, p.size, p.phase]) expect(Number.isFinite(v)).toBe(true);
  });
  it('按开关裁掉组：各组独立 seed 流，关掉一组其他组一个字节不变', () => {
    const all = generateVelvetPoints(2198);
    const ribbonOnly = generateVelvetPoints(2198, { ribbon: true, flares: false, groundGlow: false, lightHalo: false, starHalo: false });
    expect(ribbonOnly).toStrictEqual(all.slice(0, 8050));
    const noGround = generateVelvetPoints(2198, { ...ALL_ON, groundGlow: false });
    expect(noGround.filter((p) => p.kind === 4)).toStrictEqual(all.filter((p) => p.kind === 4));
    expect(noGround.filter((p) => p.kind === 2)).toStrictEqual(all.filter((p) => p.kind === 2));
    // 顺序：光带 → 灯 → 地面 → 星芒 → 顶星晕盘，kind 1 的前 720 个是灯
    expect(noGround.filter((p) => p.kind === 1)).toStrictEqual(all.filter((p) => p.kind === 1).slice(0, 720));
    expect(generateVelvetPoints(2198, { ribbon: false, flares: false, groundGlow: false, lightHalo: false, starHalo: false })).toStrictEqual([]);
    expect(generateVelvetPoints(2198, ALL_ON)).toStrictEqual(all);
  });
  it('顶星晕盘（starHalo）：开着的比关掉的多 2 个点、都排在最后、kind 5、= velvetStarHaloPoints()；晕盘不消耗随机数，关掉后前面各组一个字节不变', () => {
    const withHalo = generateVelvetPoints(2198, ALL_ON);
    const noHalo = generateVelvetPoints(2198, { ...ALL_ON, starHalo: false });
    expect(withHalo.length).toBe(noHalo.length + 2);
    expect(withHalo.slice(0, -2)).toStrictEqual(noHalo);
    expect(withHalo.slice(-2)).toStrictEqual(velvetStarHaloPoints());
    expect(withHalo.slice(-2).map((p) => p.kind)).toEqual([5, 5]);
    // 单开 starHalo 只有这两个点
    expect(generateVelvetPoints(2198, { ribbon: false, flares: false, groundGlow: false, lightHalo: false, starHalo: true })).toStrictEqual(velvetStarHaloPoints());
    // 不传 groups = 全开（含晕盘）
    expect(generateVelvetPoints(2198)).toStrictEqual(withHalo);
    // kind 5 只出现在最后两个
    expect(withHalo.filter((p) => p.kind === 5)).toHaveLength(2);
  });
  it('树身 spark 星芒：给了主粒子云的粒子源（TreePoints 那份、PARTICLE_COUNT 个粒子）才有，期望 ≈ 50000 × .8 × .24 × .032 ≈ 307（3σ ±30）；不给就只有 162 组', () => {
    expect(PARTICLE_COUNT).toBe(50000);
    const without = generateVelvetPoints(2198, { ...ALL_ON, starHalo: false });
    expect(without.length).toBe(FIXED);
    const tree = generateTreeParticleSource(PARTICLE_COUNT, 2198, PINK_VELVET.particles, VELVET_TREE_SHAPE);
    const pts = generateVelvetPoints(2198, { ...ALL_ON, starHalo: false }, tree);
    const sparks = pts.length - FIXED;
    expect(sparks).toBeGreaterThan(200);
    expect(sparks).toBeLessThan(450);
    // 每颗星芒都落在某颗粒子上、散开向量和那颗粒子相同
    const keys = new Map<string, number>();
    for (let i = 0; i < PARTICLE_COUNT; i++) keys.set(`${tree.attrs.position[i * 3]},${tree.attrs.position[i * 3 + 1]},${tree.attrs.position[i * 3 + 2]}`, i);
    for (const p of pts.slice(FIXED)) {
      const i = keys.get(p.position.join(','))!;
      expect(p.explodeDir).toEqual([tree.attrs.aExplodeDir[i * 3], tree.attrs.aExplodeDir[i * 3 + 1], tree.attrs.aExplodeDir[i * 3 + 2]]);
    }
  });
});
