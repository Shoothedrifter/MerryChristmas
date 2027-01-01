import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { Quaternion, Vector3 } from 'three';
import { createSeededRandom } from './seededRandom';
import { VELVET_TREE_SHAPE } from './treeShape';
import { TIER_COUNT, TREE_BOUNDS_RADIUS, getTierParams, sampleBranchPoint } from './particleDistribution';
import { generateFrameSlots } from './frameSlots';
import { generateVelvetGifts } from './pinkVelvetGifts';
import { buildBallFlight, flightNoiseLimit, hasFlightClearance, scatterProgress } from './ballFlight';
import {
  BALL_BREATHING, BALL_SPOT_TRIES, GIFT_COUNT, GIFT_INNER_COUNT, GIFT_MODEL_BOX, GIFT_OUTER_COUNT,
  GIFT_OUTER_LIMIT, GIFT_SCATTER, GIFT_SCATTER_UP, GIFT_STACKED_COUNT, HANGER_ANCHOR_GUARD, HANGER_OUTWARD_OFFSET,
  TREE_BASE_Y, anchorSpot, ballClearance, generateGifts, generateOrnamentBalls, generateTreeHangers, groupBallsByFinish,
  hangerRotation, sampleBranchSpot, scatterPose,
  type Gift, type OrnamentBall, type TreeHanger,
} from './ornaments';
import { BLUE_OCEAN, CLASSIC, GOLDEN_GATSBY, PINK_VELVET, TREE_STYLES, TREE_STYLE_DEFS, type BallSpec, type HangerStyle, type TreeStyle } from './treeStyles';

type P = readonly [number, number, number];
const r2 = (p: P) => Math.hypot(p[0], p[2]);
const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const DEG = Math.PI / 180;
// 多组种子跑一遍，避免某种子恰好没碰到
const SEEDS = Array.from({ length: 20 }, (_, i) => 1000 + i);

// 断言 q 挂在枝条外侧：等于某个枝轴点沿水平径向再向外推 HANGER_OUTWARD_OFFSET（枝条本身是斜的，
// 所以不能只量到枝轴的垂直距离）
const expectOnBranchEdge = (q: P, alongMin: number, alongMax: number) => {
  let best = Infinity;
  for (let t = 0; t < TIER_COUNT; t++)
    for (let j = 0; j < getTierParams(t).branchCount; j++)
      for (let k = 0; k <= 100; k++) {
        const p = sampleBranchPoint(t, j, alongMin + ((alongMax - alongMin) * k) / 100);
        const hl = Math.hypot(p[0], p[2]);
        const hx = hl < 1e-6 ? 1 : p[0] / hl;
        const hz = hl < 1e-6 ? 0 : p[2] / hl;
        best = Math.min(best, Math.hypot(q[0] - (p[0] + hx * HANGER_OUTWARD_OFFSET), q[1] - p[1], q[2] - (p[2] + hz * HANGER_OUTWARD_OFFSET)));
      }
  expect(best, `点 (${q}) 不在枝条外缘 [${alongMin}, ${alongMax}]：离最近的"枝轴 + 外推"点 ${best}`).toBeLessThanOrEqual(0.05);
};
// 水平方向夹角：facing 的水平分量和该点径向的夹角（弧度，wrap 到 [0, π]）
const yawFromRadial = (h: TreeHanger) => {
  const radial = Math.atan2(h.position[2], h.position[0]);
  let diff = Math.atan2(h.facing[2], h.facing[0]) - radial;
  if (diff > Math.PI) diff -= 2 * Math.PI;
  if (diff < -Math.PI) diff += 2 * Math.PI;
  return Math.abs(diff);
};
// 方位角排序后相邻间隔（含首尾），调用方取最小 / 最大
const angleGaps = (angles: number[]) => {
  const sorted = [...angles].sort((a, b) => a - b);
  return sorted.map((a, i) => (i === sorted.length - 1 ? sorted[0] + 2 * Math.PI - a : sorted[i + 1] - a));
};

describe('generateGifts', () => {
  const gifts = generateGifts(createSeededRandom(2026));
  const inner = gifts.slice(0, GIFT_INNER_COUNT);
  const outer = gifts.slice(GIFT_INNER_COUNT, GIFT_INNER_COUNT + GIFT_OUTER_COUNT);
  const stacked = gifts.slice(GIFT_INNER_COUNT + GIFT_OUTER_COUNT);
  // 从盒体 x 宽反推统一缩放：三个轴应该是同一个缩放 × 各自的模型尺寸
  const scaleFactor = (g: Gift) => g.scale[0] / GIFT_MODEL_BOX[g.model][0];
  // 包装纸色系（gifts 表里的 key）
  const paperKey = (g: Gift) => CLASSIC.ornaments.gifts[g.model][g.variant].key;
  // 按（模型, 变体）计数，key 形如 "0:2"
  const tally = (list: Gift[]) => {
    const counts: Record<string, number> = {};
    for (const g of list) counts[`${g.model}:${g.variant}`] = (counts[`${g.model}:${g.variant}`] ?? 0) + 1;
    return counts;
  };
  // 从叠放盒的底面高度找内圈底盒
  const findBase = (s: Gift, innerList: readonly Gift[] = inner) => innerList.find((g) => Math.abs(s.position[1] - s.scale[1] / 2 - (-7 + g.scale[1])) < 1e-9);
  // 盒子中心的方位角
  const angle = (g: Gift) => Math.atan2(g.position[2], g.position[0]);
  it('28 个 = 内圈 7 + 外圈 16 + 叠放 5', () => {
    expect(gifts).toHaveLength(GIFT_COUNT);
    expect(GIFT_COUNT).toBe(28);
    expect([GIFT_INNER_COUNT, GIFT_OUTER_COUNT, GIFT_STACKED_COUNT]).toEqual([7, 16, 5]);
    expect(GIFT_INNER_COUNT + GIFT_OUTER_COUNT + GIFT_STACKED_COUNT).toBe(GIFT_COUNT);
  });
  it('每个 variant 都在 gifts[model] 范围内（多种子）', () => {
    for (const seed of SEEDS) for (const g of generateGifts(createSeededRandom(seed))) {
      expect(Number.isInteger(g.variant), `种子 ${seed} 盒子 variant ${g.variant}`).toBe(true);
      expect(g.variant, `种子 ${seed} 模型 ${g.model} 的 variant`).toBeGreaterThanOrEqual(0);
      expect(g.variant, `种子 ${seed} 模型 ${g.model} 的 variant`).toBeLessThan(CLASSIC.ornaments.gifts[g.model].length);
    }
  });
  it('（模型, 变体）配额固定（多种子）：内圈 7 种各 1，外圈 方 2/1/1/2 · 高 2/2/1 · 扁 3/1/1，叠放 方 3 / 高 2（扁盒太矮不叠）', () => {
    for (const seed of SEEDS) {
      const all = generateGifts(createSeededRandom(seed));
      expect(tally(all.slice(0, GIFT_INNER_COUNT)), `种子 ${seed} 内圈`).toEqual({ '0:0': 1, '0:1': 1, '0:2': 1, '1:0': 1, '1:2': 1, '2:0': 1, '2:1': 1 });
      expect(tally(all.slice(GIFT_INNER_COUNT, GIFT_INNER_COUNT + GIFT_OUTER_COUNT)), `种子 ${seed} 外圈`).toEqual({
        '0:0': 2, '0:1': 1, '0:2': 1, '0:3': 2, '1:0': 2, '1:1': 2, '1:2': 1, '2:0': 3, '2:1': 1, '2:2': 1,
      });
      // 叠放的颜色是随机错开的，只能按模型计数
      expect([0, 1, 2].map((m) => all.slice(GIFT_INNER_COUNT + GIFT_OUTER_COUNT).filter((g) => g.model === m).length), `种子 ${seed} 叠放`).toEqual([3, 2, 0]);
    }
  });
  it('两圈四色配额固定（按 gifts 表的 key）：红 7 / 绿 6 / 黄 5 / 暖白 5', () => {
    for (const seed of SEEDS) {
      const keys = generateGifts(createSeededRandom(seed)).slice(0, GIFT_INNER_COUNT + GIFT_OUTER_COUNT).map(paperKey);
      const count = (k: string) => keys.filter((x) => x === k).length;
      expect([count('red'), count('green'), count('gold'), count('ivory')], `种子 ${seed}`).toEqual([7, 6, 5, 5]);
    }
  });
  it('CLASSIC 礼物表的变体数：方盒 4（酒红 / 墨绿 / 金黄 / 暖白）、高盒 3（香槟 / 墨绿 / 暖白）、扁盒 3（红宝石 / 墨绿 / 暖白），模型原色 hex 为 null', () => {
    expect(CLASSIC.ornaments.gifts.map((vs) => vs.map((p) => [p.key, p.hex]))).toEqual([
      [['red', null], ['green', '#1E7A4A'], ['gold', '#D4AF37'], ['ivory', '#F2E6CC']],
      [['gold', null], ['green', '#1E7A4A'], ['ivory', '#F2E6CC']],
      [['red', null], ['green', '#1E7A4A'], ['ivory', '#F2E6CC']],
    ]);
  });
  it('盒体尺寸 = 模型尺寸 × 统一缩放，三个轴同一个缩放', () => {
    for (const g of gifts) {
      const s = scaleFactor(g);
      for (const axis of [0, 1, 2] as const) expect(g.scale[axis], `盒子 (${g.position}) 轴 ${axis}`).toBeCloseTo(GIFT_MODEL_BOX[g.model][axis] * s, 10);
    }
  });
  it('内圈：缩放 1.3–1.85，中心半径 2.7–3.6，底面坐在地面 y = −7', () => {
    for (const g of inner) {
      expect(scaleFactor(g)).toBeGreaterThanOrEqual(1.3 - 1e-9);
      expect(scaleFactor(g)).toBeLessThanOrEqual(1.85 + 1e-9);
      expect(r2(g.position)).toBeGreaterThanOrEqual(2.7 - 1e-9);
      expect(r2(g.position)).toBeLessThanOrEqual(3.6 + 1e-9);
      expect(g.position[1] - g.scale[1] / 2).toBeCloseTo(-7, 10);
    }
  });
  it('外圈：缩放 0.95–1.45，中心半径 5.3–6.0，底面坐在地面', () => {
    for (const g of outer) {
      expect(scaleFactor(g)).toBeGreaterThanOrEqual(0.95 - 1e-9);
      expect(scaleFactor(g)).toBeLessThanOrEqual(1.45 + 1e-9);
      expect(r2(g.position)).toBeGreaterThanOrEqual(5.3 - 1e-9);
      expect(r2(g.position)).toBeLessThanOrEqual(6.0 + 1e-9);
      expect(g.position[1] - g.scale[1] / 2).toBeCloseTo(-7, 10);
    }
  });
  it('每个盒子的外缘（含对角）都不超过 6.5', () => {
    for (const g of gifts) {
      expect(r2(g.position) + (Math.hypot(g.scale[0], g.scale[2]) / 2)).toBeLessThanOrEqual(GIFT_OUTER_LIMIT + 1e-9);
    }
  });
  it('叠放：方盒或高盒、缩放 0.7–1.0，底面贴着内圈某个盒子的顶面，歪到底盒顶面的一侧（偏离中心但没出顶面），朝向和底盒相近，底盒互不重复', () => {
    const bases = new Set<P>();
    for (const s of stacked) {
      expect([0, 1]).toContain(s.model);
      expect(scaleFactor(s)).toBeGreaterThanOrEqual(0.7 - 1e-9);
      expect(scaleFactor(s)).toBeLessThanOrEqual(1.0 + 1e-9);
      const base = findBase(s);
      expect(base, `叠放盒子 (${s.position}) 底面没有贴着任何内圈盒子的顶面`).toBeDefined();
      // 水平偏移转到底盒自己的坐标（绕 y 轴转 −rotationY）：lx 沿底盒的 x 轴、lz 沿底盒的 z 轴
      const dx = s.position[0] - base!.position[0];
      const dz = s.position[2] - base!.position[2];
      const cos = Math.cos(base!.rotationY);
      const sin = Math.sin(base!.rotationY);
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      // 中心还在底盒顶面范围内，不会整个悬空
      expect(Math.abs(lx), `叠放盒子 (${s.position}) 沿底盒 x 轴偏了 ${lx}`).toBeLessThanOrEqual(base!.scale[0] / 2 + 1e-9);
      expect(Math.abs(lz), `叠放盒子 (${s.position}) 沿底盒 z 轴偏了 ${lz}`).toBeLessThanOrEqual(base!.scale[2] / 2 + 1e-9);
      // 但明显偏离中心：歪着叠，底盒的蝴蝶结才能从另一侧露出来（最小偏移 0.3 × 最窄的大盒 0.58 ≈ 0.17）
      expect(Math.hypot(lx, lz), `叠放盒子 (${s.position}) 基本居中在底盒上`).toBeGreaterThanOrEqual(0.15);
      // 朝向跟底盒差不多，稍微歪一点（±0.35 弧度）
      expect(Math.abs(s.rotationY - base!.rotationY)).toBeLessThanOrEqual(0.35 + 1e-9);
      bases.add(base!.position);
    }
    expect(bases.size).toBe(GIFT_STACKED_COUNT);
  });
  it('叠放的色系和底盒错开（多种子）：酒红 / 红宝石算同色，金黄 / 香槟算同色，不能只看 hex', () => {
    for (const seed of SEEDS) {
      const all = generateGifts(createSeededRandom(seed));
      const innerNow = all.slice(0, GIFT_INNER_COUNT);
      for (const s of all.slice(GIFT_INNER_COUNT + GIFT_OUTER_COUNT)) {
        const base = findBase(s, innerNow);
        expect(base, `种子 ${seed} 叠放盒子 (${s.position}) 没有底盒`).toBeDefined();
        expect(paperKey(s), `种子 ${seed} 叠放 (${s.position}) 和底盒 (${base!.position}) 同色系 ${paperKey(base!)}`).not.toBe(paperKey(base!));
      }
    }
  });
  // 内圈看最小间隔：7 个盒子抖动 0.35 的理论下界 2π/7 − 0.35 还是正数，且不会换序，20 个种子都在 0.58 以上。
  // 外圈 16 个盒子抖动 0.4 的理论下界已经是负数（实现允许两个盒子几乎贴在同一角度，只是概率低，实际最小间隔
  // 在 0.02–0.21 之间浮动），没有区分度；改看最大空档不超过理论上界 2π/16 + 0.4（正常 0.57–0.75，抖动放大就全超）
  it('两圈各自大致均匀（多种子）：内圈相邻方位角 ≥ 2π/7 − 0.35，外圈最大空档 ≤ 2π/16 + 0.4', () => {
    for (const seed of SEEDS) {
      const g = generateGifts(createSeededRandom(seed));
      const innerNow = g.slice(0, GIFT_INNER_COUNT);
      const outerNow = g.slice(GIFT_INNER_COUNT, GIFT_INNER_COUNT + GIFT_OUTER_COUNT);
      expect(Math.min(...angleGaps(innerNow.map(angle))), `内圈 seed ${seed}`).toBeGreaterThanOrEqual((2 * Math.PI) / GIFT_INNER_COUNT - 0.35 - 1e-9);
      expect(Math.max(...angleGaps(outerNow.map(angle))), `外圈 seed ${seed}`).toBeLessThanOrEqual((2 * Math.PI) / GIFT_OUTER_COUNT + 0.4 + 1e-9);
    }
  });
  it('确定性', () => expect(generateGifts(createSeededRandom(2026))).toEqual(gifts));
});

describe('generateOrnamentBalls', () => {
  const balls = generateOrnamentBalls(createSeededRandom(2027));
  it('48 个，半径 0.16–0.28', () => {
    expect(balls).toHaveLength(CLASSIC.ornaments.ballCount);
    expect(CLASSIC.ornaments.ballCount).toBe(48);
    for (const b of balls) { expect(b.radius).toBeGreaterThanOrEqual(CLASSIC.ornaments.ballRadius[0] - 1e-9); expect(b.radius).toBeLessThanOrEqual(CLASSIC.ornaments.ballRadius[1] + 1e-9); }
  });
  it('配色固定：金 #FFD700 20 / 银 #D4D7DE 7 / 红 #B8202A 13 / 暖白 #FFF4E0 8，金银是金属、红白是哑光', () => {
    const count = (hex: string) => balls.filter((b) => b.hex === hex).length;
    expect(count('#FFD700')).toBe(20);
    expect(count('#D4D7DE')).toBe(7);
    expect(count('#B8202A')).toBe(13);
    expect(count('#FFF4E0')).toBe(8);
    for (const b of balls) expect(b.finish).toBe(b.hex === '#FFD700' || b.hex === '#D4D7DE' ? 'metal' : 'matte');
  });
  it('挂在枝条外侧 75%–95%', () => { for (const b of balls) expectOnBranchEdge(b.position, 0.75, 0.95); });
  it('都在树包围盒内', () => {
    for (const b of balls) {
      expect(r2(b.position)).toBeLessThanOrEqual(TREE_BOUNDS_RADIUS + CLASSIC.ornaments.ballRadius[1] + 1e-9);
      expect(b.position[1]).toBeGreaterThanOrEqual(-7);
      expect(b.position[1]).toBeLessThanOrEqual(7);
    }
  });
  it('确定性', () => expect(generateOrnamentBalls(createSeededRandom(2027))).toEqual(balls));
  it('传入 avoid 时每个球离这些点至少 0.85', () => {
    for (const seed of SEEDS) {
      const random = createSeededRandom(seed);
      const occupied = generateTreeHangers(random).flat().map((h) => h.position);
      for (const b of generateOrnamentBalls(random, occupied)) {
        for (const p of occupied) expect(dist(b.position, p), `球 (${b.position}) 离挂件 (${p}) 太近`).toBeGreaterThanOrEqual(0.85 - 1e-9);
      }
    }
  });
});

describe('generateOrnamentBalls 的尺寸分级和避让距离', () => {
  const sized: ReadonlyArray<BallSpec> = [
    { finish: 'metal', hex: '#1E4FA3', count: 8, size: [0.3, 0.42] },
    { finish: 'matte', hex: '#0F2D6B', count: 8 },
  ];
  it('带 size 的项半径在各自 size 内，不带 size 的在 ballRadius 内', () => {
    const out = generateOrnamentBalls(createSeededRandom(7), [], sized, 16, [0.14, 0.24]);
    const big = out.filter((b) => b.hex === '#1E4FA3');
    const small = out.filter((b) => b.hex === '#0F2D6B');
    expect(big).toHaveLength(8);
    expect(small).toHaveLength(8);
    for (const b of big) { expect(b.radius).toBeGreaterThanOrEqual(0.3 - 1e-9); expect(b.radius).toBeLessThanOrEqual(0.42 + 1e-9); }
    for (const b of small) { expect(b.radius).toBeGreaterThanOrEqual(0.14 - 1e-9); expect(b.radius).toBeLessThanOrEqual(0.24 + 1e-9); }
  });
  it('ballClearance = 0.57 + 最大球半径：classic 0.85、带 0.42 大球 0.99', () => {
    expect(ballClearance(CLASSIC.ornaments.balls, CLASSIC.ornaments.ballRadius)).toBeCloseTo(0.85, 10);
    expect(ballClearance(sized, [0.14, 0.24])).toBeCloseTo(0.99, 10);
  });
  it('带大球的配额 + avoid → 每个球到 avoid 点 ≥ 0.57 + 最大球半径', () => {
    for (const seed of SEEDS) {
      const random = createSeededRandom(seed);
      const occupied = generateTreeHangers(random).flat().map((h) => h.position);
      const out = generateOrnamentBalls(random, occupied, sized, 16, [0.14, 0.24]);
      for (const b of out) for (const p of occupied) expect(dist(b.position, p)).toBeGreaterThanOrEqual(0.99 - 1e-9);
    }
  });
});

describe('groupBallsByFinish', () => {
  // 输入要用含 gloss 的配额：classic 没有 gloss 球，走默认配额时 g.gloss 恒为空，对 gloss 的断言全是恒真
  it('三组之和 = 输入长度、各组只含自己的 finish、gloss 球真的进了 gloss 组、空输入返回三组空数组', () => {
    const o = GOLDEN_GATSBY.ornaments;
    const out = generateOrnamentBalls(createSeededRandom(1), [], o.balls, o.ballCount, o.ballRadius);
    const g = groupBallsByFinish(out);
    expect(g.metal.length + g.matte.length + g.gloss.length).toBe(out.length);
    expect(g.metal).toHaveLength(26);
    expect(g.matte).toHaveLength(16);
    expect(g.gloss).toHaveLength(6);
    for (const b of g.metal) expect(b.finish).toBe('metal');
    for (const b of g.matte) expect(b.finish).toBe('matte');
    for (const b of g.gloss) expect(b.finish).toBe('gloss');
    expect(groupBallsByFinish([])).toEqual({ metal: [], matte: [], gloss: [] });
  });
});

describe('generateTreeHangers', () => {
  // classic 的挂件参数从这里起就是字面值（数量 / 尺寸 / 角度）：谁改了 CLASSIC.ornaments.hangers 这组测试会挂
  const [bows, snowflakes, snowmen] = generateTreeHangers(createSeededRandom(2028));
  const all = [...bows, ...snowflakes, ...snowmen];
  it('蝴蝶结 10 / 雪花 12 / 雪人 6', () => {
    expect(bows).toHaveLength(10);
    expect(snowflakes).toHaveLength(12);
    expect(snowmen).toHaveLength(6);
  });
  it('尺寸在各自范围内：蝴蝶结 [0.75, 1.0]、雪花 [0.6, 1.3]、雪人 [0.8, 1.0]', () => {
    const inRange = (list: TreeHanger[], range: readonly [number, number]) => {
      for (const h of list) { expect(h.size).toBeGreaterThanOrEqual(range[0] - 1e-9); expect(h.size).toBeLessThanOrEqual(range[1] + 1e-9); }
    };
    inRange(bows, [0.75, 1.0]);
    inRange(snowflakes, [0.6, 1.3]);
    inRange(snowmen, [0.8, 1.0]);
  });
  it('任意两个挂件（含不同种类）中心距 ≥ 1.1，多组种子都不穿插', () => {
    for (const seed of SEEDS) {
      const list = generateTreeHangers(createSeededRandom(seed)).flat();
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++)
          expect(dist(list[i].position, list[j].position), `种子 ${seed}：挂件 ${i} 和 ${j} 距离 ${dist(list[i].position, list[j].position)}`).toBeGreaterThanOrEqual(1.1 - 1e-9);
    }
  });
  it('facing 是单位向量且不朝下', () => {
    for (const h of all) {
      expect(Math.hypot(...h.facing)).toBeCloseTo(1, 10);
      expect(h.facing[1]).toBeGreaterThanOrEqual(0);
    }
  });
  it('正面朝枝条径向：水平偏转蝴蝶结 ≤ 20°、雪花 ≤ 55°、雪人 0', () => {
    for (const h of bows) expect(yawFromRadial(h)).toBeLessThanOrEqual(20 * DEG + 1e-9);
    for (const h of snowflakes) expect(yawFromRadial(h)).toBeLessThanOrEqual(55 * DEG + 1e-9);
    for (const h of snowmen) expect(yawFromRadial(h)).toBeLessThanOrEqual(1e-9);
  });
  it('roll 范围：蝴蝶结 ±25°、雪花 ±15°、雪人不转', () => {
    for (const h of bows) expect(Math.abs(h.roll)).toBeLessThanOrEqual(25 * DEG + 1e-9);
    for (const h of snowflakes) expect(Math.abs(h.roll)).toBeLessThanOrEqual(15 * DEG + 1e-9);
    for (const h of snowmen) expect(h.roll).toBeCloseTo(0, 10);
  });
  it('都挂在枝条外侧 85%–100%', () => { for (const h of all) expectOnBranchEdge(h.position, 0.85, 1.0); });
  it('确定性', () => expect(generateTreeHangers(createSeededRandom(2028))).toEqual([bows, snowflakes, snowmen]));
});

describe('hangerRotation', () => {
  const out = new Quaternion();
  const axis = (q: Quaternion, v: [number, number, number]) => new Vector3(...v).applyQuaternion(q);
  const expectDir = (v: Vector3, expected: P) => {
    expect(v.x).toBeCloseTo(expected[0], 10);
    expect(v.y).toBeCloseTo(expected[1], 10);
    expect(v.z).toBeCloseTo(expected[2], 10);
  };
  it('正面朝 +z：local Z → +z，local Y 朝上，local X → +x', () => {
    const q = hangerRotation([0, 0, 1], 0, 0, out);
    expect(q).toBe(out);
    expectDir(axis(q, [0, 0, 1]), [0, 0, 1]);
    expectDir(axis(q, [0, 1, 0]), [0, 1, 0]);
    expectDir(axis(q, [1, 0, 0]), [1, 0, 0]);
  });
  it('正面朝 −z：local Y 仍然朝上（不能倒过来）', () => {
    const q = hangerRotation([0, 0, -1], 0, 0, out);
    expectDir(axis(q, [0, 0, 1]), [0, 0, -1]);
    expectDir(axis(q, [0, 1, 0]), [0, 1, 0]);
    expectDir(axis(q, [1, 0, 0]), [-1, 0, 0]);
  });
  it('正面朝 ±x：local Y 朝上', () => {
    for (const sign of [1, -1]) {
      const q = hangerRotation([sign, 0, 0], 0, 0, out);
      expectDir(axis(q, [0, 0, 1]), [sign, 0, 0]);
      expectDir(axis(q, [0, 1, 0]), [0, 1, 0]);
    }
  });
  it('斜向（含 −z 侧）：local Z 对准 facing，local Y 尽量朝上且和 facing 垂直', () => {
    // −z 侧的斜向最容易被最短旋转甩歪（spike 里蝴蝶结就是这样倒了一半），必须覆盖
    for (const f of [[0.6, 0.3, 0.7], [-0.7, 0.2, -0.7], [0.7, 0.25, -0.7], [-0.6, 0.2, 0.8], [0, 0.3, -1]]) {
      const len = Math.hypot(...f);
      const facing: P = [f[0] / len, f[1] / len, f[2] / len];
      const q = hangerRotation(facing, 0, 0, out);
      const z = axis(q, [0, 0, 1]);
      expectDir(z, facing);
      const y = axis(q, [0, 1, 0]);
      expect(y.y, `facing ${f} 时 local Y 的 y 分量 ${y.y}`).toBeGreaterThan(0.9);
      expect(y.dot(z)).toBeCloseTo(0, 10);
    }
  });
  it('roll 绕法线转：正面朝 +z 时 roll 90° 把 local Y 转到 −x', () => {
    const q = hangerRotation([0, 0, 1], 90 * DEG, 0, out);
    expectDir(axis(q, [0, 0, 1]), [0, 0, 1]);
    expectDir(axis(q, [0, 1, 0]), [-1, 0, 0]);
  });
  it('lean 绕 local X 俯仰：正面朝 +z、roll 0 时 lean +90° 把 local Y 转到 +z（顶端朝外）、local Z 转到 −y（正面朝下）', () => {
    const q = hangerRotation([0, 0, 1], 0, 90 * DEG, out);
    expectDir(axis(q, [0, 1, 0]), [0, 0, 1]);
    expectDir(axis(q, [0, 0, 1]), [0, -1, 0]);
    expectDir(axis(q, [1, 0, 0]), [1, 0, 0]);
  });
  it('lean 在 roll 之后应用、roll 的结果不受 lean 0 影响', () => {
    const q = hangerRotation([0, 0, 1], 90 * DEG, 0, out);
    expectDir(axis(q, [0, 1, 0]), [-1, 0, 0]);
  });
});

// 几何（飞散距离 / 延迟 / 螺旋 / 噪声幅度）在 scatterPose.test.ts 里把噪声 stub 掉精确测；这里用真实噪声，
// 多个种子 × 多个时刻扫一遍，确认散开的全过程里没有任何一件装饰穿到地面下面
describe('散开后不穿地（地面在树局部 y = TREE_BASE_Y）', () => {
  const TIMES = Array.from({ length: 40 }, (_, i) => i * 0.5);
  const o: [number, number, number] = [0, 0, 0];
  it('礼物：地上的静止时盒底贴地，叠放的坐在底盒顶上；沿 GIFT_SCATTER_UP 散开后盒底都始终在地面之上', () => {
    for (const seed of SEEDS) {
      generateGifts(createSeededRandom(seed)).forEach((g, i) => {
        // scatterPose 给的是盒体中心，实例矩阵原点在盒底，要再往下挪半个盒高
        scatterPose(g.position, 0, 7.3, o, { up: GIFT_SCATTER_UP, drift: 0 });
        // 前 23 个放在地上（drift 0 让它们一动不动，盒底就贴着地面），后 5 个叠在内圈大盒的顶上
        const bottom = o[1] - g.scale[1] / 2;
        if (i < GIFT_INNER_COUNT + GIFT_OUTER_COUNT) expect(bottom, `seed ${seed} #${i}`).toBeCloseTo(TREE_BASE_Y, 10);
        else expect(bottom, `seed ${seed} #${i}`).toBeGreaterThan(TREE_BASE_Y);
        for (const t of TIMES) {
          scatterPose(g.position, 1, t, o, { up: GIFT_SCATTER_UP, drift: 0 });
          expect(o[1] - g.scale[1] / 2, `seed ${seed} #${i} t=${t}`).toBeGreaterThan(TREE_BASE_Y);
        }
      });
    }
  });
  it('装饰球：枝上下方的球不往下飞，球底始终在地面之上', () => {
    for (const seed of SEEDS) {
      for (const b of generateOrnamentBalls(createSeededRandom(seed))) {
        for (const t of TIMES) {
          scatterPose(b.position, 1, t, o);
          expect(o[1] - b.radius, `seed ${seed} t=${t}`).toBeGreaterThan(TREE_BASE_Y);
        }
      }
    }
  });
  it('挂件（蝴蝶结 / 雪花 / 雪人）：中心到底面按半个 size 算，底面始终在地面之上', () => {
    for (const seed of SEEDS) {
      const h = generateTreeHangers(createSeededRandom(seed)).flat();
      for (const x of h) {
        for (const t of TIMES) {
          scatterPose(x.position, 1, t, o);
          expect(o[1] - x.size / 2, `seed ${seed} t=${t}`).toBeGreaterThan(TREE_BASE_Y);
        }
      }
    }
  });
});

describe('generateTreeHangers 按 hangers 表', () => {
  it('两项（去掉雪人）：返回长度 2，各组数量对应 count，互相避让', () => {
    const [bow, snowflake] = CLASSIC.ornaments.hangers;
    const groups = generateTreeHangers(createSeededRandom(11), [bow, snowflake]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveLength(10);
    expect(groups[1]).toHaveLength(12);
    const all = groups.flat();
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(dist(all[i].position, all[j].position)).toBeGreaterThanOrEqual(1.1 - 1e-9);
  });
  it('空表 → []', () => {
    expect(generateTreeHangers(createSeededRandom(1), [])).toEqual([]);
  });
  it('两类共用一个模型、tilt 不同：两组的 facing.y 对应各自的 tilt', () => {
    const a: HangerStyle = { model: 'snowflake_champagne', count: 3, size: [0.6, 1.3], tilt: 0.35, rollRange: 0, yawJitter: 0 };
    const b: HangerStyle = { ...a, count: 3, tilt: 0.9 };
    const [ga, gb] = generateTreeHangers(createSeededRandom(13), [a, b]);
    for (const h of ga) expect(h.facing[1]).toBeCloseTo(0.35 / Math.hypot(1, 0.35), 6);
    for (const h of gb) expect(h.facing[1]).toBeCloseTo(0.9 / Math.hypot(1, 0.9), 6);
  });
  it('leanRange：|lean| ≤ leanRange 且不全为 0；classic 的 lean 全 0', () => {
    const a: HangerStyle = { model: 'snowflake_champagne', count: 6, size: [0.6, 1.3], tilt: 0.35, rollRange: 0, yawJitter: 0, leanRange: 30 * DEG };
    const [ga] = generateTreeHangers(createSeededRandom(17), [a]);
    for (const h of ga) expect(Math.abs(h.lean)).toBeLessThanOrEqual(30 * DEG + 1e-9);
    expect(ga.some((h) => Math.abs(h.lean) > 1e-6)).toBe(true);
    for (const h of generateTreeHangers(createSeededRandom(17), CLASSIC.ornaments.hangers).flat()) expect(h.lean).toBe(0);
  });
  it('leanRange 为 0 或不填时不消耗随机数：同 seed 下后续挂件位置不变；填了非 0 才变', () => {
    const [bow, snowflake] = CLASSIC.ornaments.hangers;
    const base = generateTreeHangers(createSeededRandom(19), [bow, snowflake]);
    const zero = generateTreeHangers(createSeededRandom(19), [{ ...bow, leanRange: 0 }, snowflake]);
    const nonzero = generateTreeHangers(createSeededRandom(19), [{ ...bow, leanRange: 30 * DEG }, snowflake]);
    expect(zero).toEqual(base);
    expect(nonzero[1].map((h) => h.position)).not.toEqual(base[1].map((h) => h.position));
  });
  it('lift：挂件中心沿 Y 抬 lift × size，水平位置和 size 不变（不消耗随机数）', () => {
    const a: HangerStyle = { model: 'snowflake_champagne', count: 6, size: [0.6, 1.3], tilt: 0.35, rollRange: 0, yawJitter: 0 };
    const [flat] = generateTreeHangers(createSeededRandom(23), [a]);
    const [lifted] = generateTreeHangers(createSeededRandom(23), [{ ...a, lift: 0.2 }]);
    for (let i = 0; i < flat.length; i++) {
      expect(lifted[i].position[0]).toBeCloseTo(flat[i].position[0], 10);
      expect(lifted[i].position[2]).toBeCloseTo(flat[i].position[2], 10);
      expect(lifted[i].position[1] - flat[i].position[1]).toBeCloseTo(0.2 * flat[i].size, 10);
      expect(lifted[i].size).toBe(flat[i].size);
    }
  });
  // 抬高后的位置才是挂件的真实位置：避让距离要把最大抬升量算进去，否则抬完会贴到邻居身上（Blue Ocean 的花就是这样穿到 1.08）
  it('lift > 0 时抬后的位置也和已放的挂件保持 ≥ 1.1', () => {
    const flower: HangerStyle = { model: 'ocean_frost', count: 10, size: [0.5, 0.65], tilt: 0.2, rollRange: 180 * DEG, yawJitter: 45 * DEG, leanRange: 25 * DEG, lift: 0.15 };
    const table: readonly HangerStyle[] = [flower, { ...flower, model: 'ocean_champagne', count: 8 }, GOLDEN_GATSBY.ornaments.hangers[0]];
    for (const seed of SEEDS) {
      const list = generateTreeHangers(createSeededRandom(seed), table).flat();
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++)
        expect(dist(list[i].position, list[j].position), `种子 ${seed}`).toBeGreaterThanOrEqual(1.1 - 1e-9);
    }
  });
});

describe('generateOrnamentBalls 按配额表', () => {
  it('配额 3 金属蓝 + 2 哑光绿、ballCount 5：5 个球、finish / hex 按表', () => {
    const balls = generateOrnamentBalls(createSeededRandom(1), [], [{ finish: 'metal', hex: '#0000ff', count: 3 }, { finish: 'matte', hex: '#00ff00', count: 2 }], 5);
    expect(balls).toHaveLength(5);
    expect(balls.filter((b) => b.finish === 'metal' && b.hex === '#0000ff')).toHaveLength(3);
    expect(balls.filter((b) => b.finish === 'matte' && b.hex === '#00ff00')).toHaveLength(2);
  });
  it('默认参数就是 CLASSIC：同 seed 和显式传 CLASSIC 的结果一样', () => {
    expect(generateOrnamentBalls(createSeededRandom(3))).toEqual(generateOrnamentBalls(createSeededRandom(3), [], CLASSIC.ornaments.balls, CLASSIC.ornaments.ballCount));
  });
});

describe('generateGifts 按 gifts 表', () => {
  // 和 CLASSIC 同形状、key 排列不同：方盒 [red, green, gold, ivory] → [ivory, gold, green, red]，高盒 / 扁盒的首位换成 ivory
  const swapped: typeof CLASSIC.ornaments.gifts = [
    [{ key: 'ivory', hex: '#F2E6CC' }, { key: 'gold', hex: '#D4AF37' }, { key: 'green', hex: '#1E7A4A' }, { key: 'red', hex: null }],
    [{ key: 'ivory', hex: '#F2E6CC' }, { key: 'green', hex: '#1E7A4A' }, { key: 'gold', hex: null }],
    [{ key: 'ivory', hex: '#F2E6CC' }, { key: 'green', hex: '#1E7A4A' }, { key: 'red', hex: null }],
  ];
  it('variant 索引都在 gifts[model] 范围内', () => {
    const gifts = generateGifts(createSeededRandom(5));
    for (const g of gifts) expect(g.variant).toBeGreaterThanOrEqual(0);
    for (const g of gifts) expect(g.variant).toBeLessThan(CLASSIC.ornaments.gifts[g.model].length);
  });
  // 表只改颜色：叠放盒按"key ≠ 底盒 key"挑 variant，候选数变了只会换 variant，不会多消耗一次 random
  it('换一份同形状的 gifts 表：各 seed 下 model / 位置 / 尺寸 / 朝向都不变', () => {
    const strip = (g: Gift) => `${g.model} ${g.position} ${g.scale} ${g.rotationY}`;
    for (const seed of SEEDS) {
      expect(generateGifts(createSeededRandom(seed), swapped).map(strip), `种子 ${seed}`).toEqual(generateGifts(createSeededRandom(seed)).map(strip));
    }
  });
  it('换 key 排列不同的表：至少有一个 seed 的叠放盒 variant 不同（gifts 参数真的参与布局）', () => {
    const differs = SEEDS.some((seed) => JSON.stringify(generateGifts(createSeededRandom(seed), swapped)) !== JSON.stringify(generateGifts(createSeededRandom(seed))));
    expect(differs).toBe(true);
  });
});

describe.each(TREE_STYLES)('%s 的挂件不穿插', (id) => {
  it('任意两个挂件中心距 ≥ 1.1，20 组种子', () => {
    for (const seed of SEEDS) {
      const list = generateTreeHangers(createSeededRandom(seed), TREE_STYLE_DEFS[id].ornaments.hangers).flat();
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++)
        expect(dist(list[i].position, list[j].position)).toBeGreaterThanOrEqual(1.1 - 1e-9);
    }
  });
});

describe('Blue Ocean 的大球不穿挂件', () => {
  it('用 BLUE_OCEAN.ornaments 跑布局，每个球到每个挂件 ≥ 0.99（0.57 + 0.42）', () => {
    const o = BLUE_OCEAN.ornaments;
    for (let seed = 1; seed <= 10; seed++) {
      const random = createSeededRandom(seed);
      const occupied = generateTreeHangers(random, o.hangers).flat().map((h) => h.position);
      const balls = generateOrnamentBalls(random, occupied, o.balls, o.ballCount, o.ballRadius);
      expect(balls).toHaveLength(48);
      for (const b of balls) for (const p of occupied) expect(dist(b.position, p)).toBeGreaterThanOrEqual(0.99 - 1e-9);
    }
  });
});

// ─── Pink Velvet 高保真阶段 A：构图锚点 + 球互相避让 ───
// 两条路径都由风格表的可选字段门控（anchors / ballAvoidBalls），字段缺省时代码路径、消耗、返回值一字不改

describe('anchorSpot（Pink Velvet 构图锚点 → 树局部坐标）', () => {
  it('锚点就是树局部坐标：position 原样返回（独立数组）、outward = 水平径向单位向量、y = 0；不消耗 random', () => {
    const s = anchorSpot([-0.5407, 3.2678, 1.5286]);
    expect(s.position).toEqual([-0.5407, 3.2678, 1.5286]);
    expect(s.position).not.toBe(PINK_VELVET.ornaments.hangers[0].anchors![0] as unknown);
    const r = Math.hypot(0.5407, 1.5286);
    expect(s.outward[0]).toBeCloseTo(-0.5407 / r, 10);
    expect(s.outward[1]).toBe(0);
    expect(s.outward[2]).toBeCloseTo(1.5286 / r, 10);
    expect(Math.hypot(...s.outward)).toBeCloseTo(1, 10);
    // 在树轴上（x = z = 0）时径向没有定义，退回 +Z
    expect(anchorSpot([0, 1, 0]).outward).toEqual([0, 0, 1]);
  });
  it('Pink Velvet 的六个大结锚点 = 原型 layout.json 的 html 坐标经 local()（[11x, −7 + 11(y + .685), 11z]）：字面值锁死，谁改了会挂', () => {
    // html：[-.0491571,.248438,.1389652] [.1417417,-.03613,.2722604] [-.2708847,-.26158,.315155] [.479,-.4219,.034] [-.0654,-.2115,-.3849] [.2106,.029,-.1565]
    expect(PINK_VELVET.ornaments.hangers[0].anchors).toEqual([
      [-0.5407, 3.2678, 1.5286], [1.5592, 0.1376, 2.9949], [-2.9797, -2.3424, 3.4667],
      [5.2693, -4.1059, 0.3737], [-0.7199, -1.7913, -4.2341], [2.3164, 0.854, -1.7218],
    ]);
  });
});

// 大结正面（沿最终 facing 的水平分量）前方 HANGER_ANCHOR_GUARD 处的占用点：中心距避让挡不住"球正好飘在主结和相机之间"
const guardOf = (h: TreeHanger): P => {
  const hl = Math.hypot(h.facing[0], h.facing[2]);
  return [h.position[0] + (h.facing[0] / hl) * HANGER_ANCHOR_GUARD, h.position[1], h.position[2] + (h.facing[2] / hl) * HANGER_ANCHOR_GUARD];
};

describe('generateTreeHangers 的构图锚点（Pink Velvet）', () => {
  const o = PINK_VELVET.ornaments;
  const anchors = o.hangers[0].anchors!;
  it('前 6 个丝绒大结钉在 anchors 上：position 精确等于 anchorSpot，facing 的水平偏转 ≤ yawJitter', () => {
    expect(o.hangers[0].model).toBe('velvet_bow');
    expect(anchors).toHaveLength(6);
    const groups = generateTreeHangers(createSeededRandom(5), o.hangers);
    const [bows] = groups;
    expect(bows).toHaveLength(6);
    for (let i = 0; i < 6; i++) {
      const spot = anchorSpot(anchors[i]);
      expect(bows[i].position, `大结 ${i}`).toEqual(spot.position);
      // facing 的水平分量和锚点径向的夹角（弧度）
      const hl = Math.hypot(bows[i].facing[0], bows[i].facing[2]);
      const dot = (bows[i].facing[0] / hl) * spot.outward[0] + (bows[i].facing[2] / hl) * spot.outward[2];
      expect(Math.acos(Math.min(1, dot)), `大结 ${i} 的水平偏转`).toBeLessThanOrEqual(o.hangers[0].yawJitter + 1e-9);
    }
  });
  it('传入的 occupied 表摆完后 = 全部挂件位置 + 6 个 guard，每个 guard = 大结 position + facing 水平方向归一化 × 0.6', () => {
    expect(HANGER_ANCHOR_GUARD).toBe(0.6);
    const occupied: [number, number, number][] = [];
    const groups = generateTreeHangers(createSeededRandom(5), o.hangers, occupied);
    const [bows] = groups;
    const total = o.hangers.reduce((n, h) => n + h.count, 0);
    expect(occupied).toHaveLength(total + 6);
    const positions = groups.flat().map((h) => h.position);
    // 表里的每一项要么是某个挂件的位置、要么是某个大结的 guard
    for (const p of occupied) {
      const isPosition = positions.some((q) => dist(p, q) < 1e-9);
      const isGuard = bows.some((h) => dist(p, guardOf(h)) < 1e-9);
      expect(isPosition || isGuard, `表里的点 (${p}) 既不是挂件位置也不是 guard`).toBe(true);
    }
    for (const h of bows) expect(occupied.some((p) => dist(p, guardOf(h)) < 1e-9), `大结 (${h.position}) 的 guard 不在表里`).toBe(true);
    // guard 不和挂件位置重合（真的是另一个点）
    for (const h of bows) for (const q of positions) expect(dist(guardOf(h), q)).toBeGreaterThan(0.3);
  });
  it('没有 anchors 的表（CLASSIC）：不传第三参和传空数组结果一致、消耗一致，表 = 挂件位置', () => {
    const run = (withTable: boolean) => {
      const rng = createSeededRandom(2028);
      let calls = 0;
      const random = () => {
        calls++;
        return rng();
      };
      const table: [number, number, number][] = [];
      const groups = withTable ? generateTreeHangers(random, CLASSIC.ornaments.hangers, table) : generateTreeHangers(random, CLASSIC.ornaments.hangers);
      return { groups, table, calls, next: random() };
    };
    const a = run(false);
    const b = run(true);
    expect(b.groups).toEqual(a.groups);
    expect(b.calls).toBe(a.calls);
    expect(b.next).toBe(a.next);
    expect(b.table).toEqual(a.groups.flat().map((h) => h.position));
  });
  it('锚点不消耗位置随机数：6 个大结的 yaw / size / roll / lean 依次就是随机流最前面的 24 个数（每个 4 次、没有位置的份）', () => {
    const spec = o.hangers[0];
    const rng = createSeededRandom(9);
    const raw = Array.from({ length: 24 }, () => rng());
    const [bows] = generateTreeHangers(createSeededRandom(9), o.hangers);
    for (let i = 0; i < 6; i++) {
      const [ry, rs, rr, rl] = raw.slice(4 * i, 4 * i + 4);
      const spot = anchorSpot(anchors[i]);
      const yaw = (ry - 0.5) * 2 * spec.yawJitter;
      const ox = spot.outward[0] * Math.cos(yaw) - spot.outward[2] * Math.sin(yaw);
      const oz = spot.outward[0] * Math.sin(yaw) + spot.outward[2] * Math.cos(yaw);
      const length = Math.hypot(ox, spec.tilt, oz);
      expect(bows[i].size, `大结 ${i} size`).toBeCloseTo(spec.size[0] + (spec.size[1] - spec.size[0]) * rs, 10);
      expect(bows[i].roll, `大结 ${i} roll`).toBeCloseTo((rr - 0.5) * 2 * spec.rollRange, 10);
      expect(bows[i].lean, `大结 ${i} lean`).toBeCloseTo((rl - 0.5) * 2 * spec.leanRange!, 10);
      expect(bows[i].facing[0], `大结 ${i} facing.x`).toBeCloseTo(ox / length, 10);
      expect(bows[i].facing[2], `大结 ${i} facing.z`).toBeCloseTo(oz / length, 10);
    }
    // 对照：同一 seed 把 anchors 去掉，大结的位置是采样来的，不再落在锚点上
    const [flatBows] = generateTreeHangers(createSeededRandom(9), o.hangers.map((h, i) => (i === 0 ? { ...h, anchors: undefined } : h)));
    expect(flatBows.filter((h, i) => dist(h.position, bows[i].position) > 1e-6).length).toBeGreaterThan(0);
  });
});

// 相框、礼物、挂件和球按舞台的顺序共用一条随机流。Pink Velvet 还会在相框位上继续登记挂件和锚点的正面保护区。
function sceneBallLayout(id: TreeStyle, seed: number) {
  const random = createSeededRandom(seed);
  const { ornaments, shape } = TREE_STYLE_DEFS[id];
  const frames = generateFrameSlots(random, shape).map((frame) => frame.position);
  const velvet = ornaments.giftLayout === 'velvet';
  if (velvet) generateVelvetGifts(random);
  else generateGifts(random, ornaments.gifts);
  const occupied = velvet ? [...frames] : undefined;
  const groups = generateTreeHangers(random, ornaments.hangers, occupied, shape);
  const obstacles = occupied ?? [...groups.flat().map((hanger) => hanger.position), ...frames];
  const balls = generateOrnamentBalls(random, obstacles, ornaments.balls, ornaments.ballCount, ornaments.ballRadius, {
    avoidBalls: ornaments.ballAvoidBalls, tries: ornaments.ballPlacementAttempts, fallback: ornaments.ballFallback, drift: ornaments.ballDrift, shape,
  });
  return { balls, obstacles };
}

function minimumBallGap(balls: readonly OrnamentBall[], positions: readonly P[]): number {
  let minimum = Infinity;
  for (let i = 0; i < balls.length; i++) {
    for (let j = 0; j < i; j++) {
      minimum = Math.min(minimum, dist(positions[i], positions[j]) - balls[i].radius - balls[j].radius);
    }
  }
  return minimum;
}

function animatedBallGap(balls: readonly OrnamentBall[], expansion: number, time: number): number {
  return minimumBallGap(balls, balls.map(({ position, scatter }) => {
    const out: [number, number, number] = [0, 0, 0];
    scatterPose(position, expansion, time, out, scatter);
    return out;
  }));
}

describe('舞台装饰球的三维避让', () => {
  it.each(TREE_STYLES)('%s，种子 0–999：48 颗球的间距、挂件和相框净空、颜色材质配额及半径', (id) => {
    const o = TREE_STYLE_DEFS[id].ornaments;
    const clearance = ballClearance(o.balls, o.ballRadius);
    const specs = new Map(o.balls.map((spec) => [spec.hex, spec]));
    for (let seed = 0; seed < 1000; seed++) {
      const { balls, obstacles } = sceneBallLayout(id, seed);
      expect(balls.length, `种子 ${seed}`).toBe(48);
      const gap = minimumBallGap(balls, balls.map((ball) => ball.position));
      expect(gap, `种子 ${seed} 的最小球面间距`).toBeGreaterThanOrEqual(id === 'pink_velvet' ? 0 : BALL_BREATHING - 1e-10);
      const counts = new Map<string, number>();
      for (const ball of balls) {
        const spec = specs.get(ball.hex);
        if (!spec || spec.finish !== ball.finish) throw new Error(`种子 ${seed} 球的颜色或材质与配额不符`);
        counts.set(ball.hex, (counts.get(ball.hex) ?? 0) + 1);
        const [lo, hi] = spec.size ?? o.ballRadius;
        if (!(ball.radius >= lo && ball.radius <= hi)) throw new Error(`种子 ${seed} 半径越界 ${ball.radius}`);
        if (obstacles.some((point) => dist(point, ball.position) < clearance - 1e-10)) {
          throw new Error(`种子 ${seed} 球 ${ball.position} 距挂件或相框小于 ${clearance}`);
        }
      }
      for (const spec of o.balls) expect(counts.get(spec.hex), `种子 ${seed} 配额 ${spec.hex}`).toBe(spec.count);
    }
  }, 60000);

  it.each(TREE_STYLES)('%s 在相同种子下重现同一布局，待机漂移后球体仍分离', (id) => {
    for (const seed of [0, 62, 493, 999]) {
      const { balls } = sceneBallLayout(id, seed);
      expect(sceneBallLayout(id, seed).balls).toEqual(balls);
      for (const t of [0, 0.5, 1.75, 5, 13, 31, 60]) {
        expect(animatedBallGap(balls, 0, t), `种子 ${seed}，待机 ${t} 秒`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it.each(['classic', 'golden_gatsby', 'blue_ocean'] as const)('%s 在展开、停留和倒序收回时保持球面分离', (id) => {
    for (const seed of [0, 1, 7, 19, 62, 88, 493, 999]) {
      const { balls } = sceneBallLayout(id, seed);
      const progress = [0, 0.15, 0.35, 0.55, 0.75, 0.92, 1];
      const roundTrip = [...progress, 1, ...progress.slice().reverse()];
      for (const startTime of [0, 7.5, 23, 61]) {
        for (const [step, expansion] of roundTrip.entries()) {
          const time = startTime + step / 10;
          expect(animatedBallGap(balls, expansion, time), `种子 ${seed}，展开 ${expansion}，时刻 ${time}`).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it.each(['classic', 'golden_gatsby', 'blue_ocean'] as const)('%s 的每颗球仍会飞离树冠并沿原来的旋转曲线复位', (id) => {
    for (const ball of sceneBallLayout(id, 62).balls) {
      const out: [number, number, number] = [0, 0, 0];
      const original: [number, number, number] = [0, 0, 0];
      for (const expansion of [0, 0.25, 0.5, 1, 0.5, 0]) {
        const { yaw } = scatterPose(ball.position, expansion, 8, out, ball.scatter);
        expect(yaw).toBe(scatterPose(ball.position, expansion, 8, original).yaw);
        if (expansion === 0) expect(dist(out, ball.position)).toBeLessThanOrEqual(Math.sqrt(3) * 0.03);
        if (expansion === 1) expect(dist(out, ball.position)).toBeGreaterThan(2);
      }
    }
  });

  it('两球在同一段的两个端点都安全，段中交换位置仍须拒绝该轨迹', () => {
    const first = buildBallFlight([0, 0, 0], [12, 0, 0], 0, 0.03);
    const segments = first.noiseLimits.length - 1;
    const segment = Math.floor(segments / 3);
    const left = scatterProgress(segment / segments, 0);
    const right = scatterProgress((segment + 1) / segments, 0);
    const startX = 12 * (left + right);
    const second = buildBallFlight([startX, 0, 0], [-12, 0, 0], 0, 0.03);
    expect(Math.min(Math.abs(startX - 24 * left), Math.abs(startX - 24 * right))).toBeGreaterThan(0.06);
    expect(hasFlightClearance(second, [first], 0)).toBe(false);
  });

  it.each([62, 493])('Blue Ocean 种子 %i 的噪声即使迎面推到上限，段内和段边界仍有净空', (seed) => {
    const { balls } = sceneBallLayout('blue_ocean', seed);
    const budgets = balls.map((ball) => {
      if (!ball.scatter?.noiseLimits) throw new Error('缺少该球的漂移上限');
      return ball.scatter.noiseLimits;
    });
    const noNoise = { noiseLimits: new Float64Array(budgets[0].length) };
    const segments = budgets[0].length - 1;
    let worst = Infinity;
    for (let step = 0; step <= 3 * segments; step++) {
      const expansion = step / (3 * segments);
      const positions = balls.map((ball) => {
        const out: [number, number, number] = [0, 0, 0];
        scatterPose(ball.position, expansion, 0, out, noNoise);
        return out;
      });
      const radii = balls.map((ball, i) => ball.radius + flightNoiseLimit(budgets[i], expansion));
      for (let i = 0; i < balls.length; i++) {
        for (let j = 0; j < i; j++) {
          worst = Math.min(worst, dist(positions[i], positions[j]) - radii[i] - radii[j]);
        }
      }
    }
    expect(worst).toBeGreaterThan(0);
  });

  it.each([
    [62, '70d22c615f99f688e57b8bc99649bdc857af1fc4bb7236cd165c0d8d4ab1e4bb'],
    [493, 'a04c87041abbdd6e5ff4c058fd5d0b42fd1c07c16231e7feb6268a0ca45f8ed6'],
  ] as const)('Pink Velvet 种子 %i 保留原有 48 颗球和原来的运动参数', (seed, expected) => {
    const { balls } = sceneBallLayout('pink_velvet', seed);
    // 取自修复前的 7b20a0f，保留到小数点后七位，避免平台间三角函数尾数差异。
    const rows = balls.map((b) => [...b.position.map((v) => v.toFixed(7)), b.radius.toFixed(7), b.finish, b.hex]);
    expect(createHash('sha256').update(JSON.stringify(rows)).digest('hex')).toBe(expected);
    expect(balls.every((ball) => ball.scatter === undefined)).toBe(true);
  });

  it('随机候选反复落到同一障碍物上时，二次搜索保持挂枝、球间距和随机数消耗', () => {
    const obstacle = sampleBranchSpot(0.75, 0.95, () => 0.5).position;
    let calls = 0;
    const random = () => { calls++; return 0.5; };
    const palette: BallSpec[] = [
      { finish: 'metal', hex: '#DEE8FF', count: 1 }, { finish: 'gloss', hex: '#F6A020', count: 1 },
    ];
    const layout = () => generateOrnamentBalls(random, [obstacle], palette, 2, [0.3, 0.4], { avoidBalls: true, tries: 1, drift: 0.03 });
    const balls = layout();
    // 洗牌 1 次，两个球各 1 次半径、2 次候选（每次候选 3 个随机数）。
    expect(calls).toBe(15);
    expect(layout()).toEqual(balls);
    expect(minimumBallGap(balls, balls.map((ball) => ball.position))).toBeGreaterThanOrEqual(BALL_BREATHING - 1e-10);
    for (const ball of balls) {
      expect(dist(ball.position, obstacle)).toBeGreaterThanOrEqual(ballClearance(palette, [0.3, 0.4]));
      expectOnBranchEdge(ball.position, 0.75, 0.95);
    }
  });
});

describe('generateOrnamentBalls 的球互相避让（Pink Velvet）', () => {
  const o = PINK_VELVET.ornaments;
  const clearance = ballClearance(o.balls, o.ballRadius);
  // 保留最初引入锚点时的单元用例；上面的整树测试另行覆盖程序化礼盒和树形 remap。
  const layout = (seed: number) => {
    const random = createSeededRandom(seed);
    const frames = generateFrameSlots(random).map((f) => f.position);
    generateGifts(random, o.gifts);
    const occupied: [number, number, number][] = [];
    const groups = generateTreeHangers(random, o.hangers, occupied);
    const balls = generateOrnamentBalls(random, [...occupied, ...frames], o.balls, o.ballCount, o.ballRadius, { avoidBalls: true, fallback: o.ballFallback });
    return { groups, occupied, frames, balls };
  };
  // 按 hex 找配额项（Pink Velvet 五项的 hex 互不相同）
  const sizeOf = (hex: string) => o.balls.find((s) => s.hex === hex)!.size ?? o.ballRadius;
  // 球心到两类障碍的冲突量：要求距离 − 实际距离，> 0 就是没让开
  const conflict = (b: { position: P; radius: number }, points: readonly P[], placed: readonly { position: P; radius: number }[]) => {
    let worst = 0;
    for (const p of points) worst = Math.max(worst, clearance - dist(b.position, p));
    for (const c of placed) worst = Math.max(worst, c.radius + b.radius + BALL_BREATHING - dist(b.position, c.position));
    return worst;
  };
  it('种子 0..999：任意两球距离 ≥ r1 + r2（0 对相交）、每球到 occupied / 相框位 ≥ ballClearance、半径在各自 spec 的 size 内', () => {
    let minRatio = Infinity;
    let fallbackBalls = 0;
    let maxFallbackPerSeed = 0;
    let worstBreathingSlack = Infinity;
    // 挂件之间的间距也顺手统计：锚点 + 6 个 guard 进了占用表，27 个随机挂件的空间比以前紧
    let minHangerDistance = Infinity;
    let hangerOverlapPairs = 0;
    // 1000 个种子 × 48 球 × 50 个占用点的断言有几百万次：先裸比、只在实际违规时才拼消息，否则光拼模板字符串就要十几秒
    const violations: string[] = [];
    for (let seed = 0; seed <= 999; seed++) {
      const { balls, occupied, frames, groups } = layout(seed);
      if (balls.length !== 48) violations.push(`种子 ${seed}：${balls.length} 个球`);
      const hangers = groups.flat();
      for (let a = 0; a < hangers.length; a++)
        for (let b = a + 1; b < hangers.length; b++) {
          const d = dist(hangers[a].position, hangers[b].position);
          minHangerDistance = Math.min(minHangerDistance, d);
          if (d < 1.1 - 1e-9) hangerOverlapPairs++;
        }
      const points = [...occupied, ...frames];
      let fallback = 0;
      for (let i = 0; i < balls.length; i++) {
        const b = balls[i];
        const [lo, hi] = sizeOf(b.hex);
        if (b.radius < lo - 1e-9 || b.radius > hi + 1e-9) violations.push(`种子 ${seed} 球 ${i} ${b.hex} 半径 ${b.radius} 不在 [${lo}, ${hi}]`);
        for (const p of points) {
          const d = dist(b.position, p);
          if (d < clearance - 1e-9) violations.push(`种子 ${seed} 球 ${i} (${b.position}) 离占用点 (${p}) 只有 ${d} < ${clearance}`);
        }
        for (let j = 0; j < i; j++) {
          const c = balls[j];
          const d = dist(b.position, c.position);
          if (d < b.radius + c.radius - 1e-9) violations.push(`种子 ${seed} 球 ${i} 和 ${j} 相交：${d} < ${b.radius + c.radius}`);
          minRatio = Math.min(minRatio, d / (b.radius + c.radius));
          worstBreathingSlack = Math.min(worstBreathingSlack, d - b.radius - c.radius);
        }
        if (conflict(b, points, balls.slice(0, i)) > 1e-9) fallback++;
      }
      fallbackBalls += fallback;
      maxFallbackPerSeed = Math.max(maxFallbackPerSeed, fallback);
    }
    console.log(`[pink ballAvoidBalls] 种子 0..999：最小 d/(r1+r2) = ${minRatio.toFixed(4)}，最小 d−r1−r2 = ${worstBreathingSlack.toFixed(4)}（呼吸 ${BALL_BREATHING}），fallback 球总数 = ${fallbackBalls}，单种子最大 fallback = ${maxFallbackPerSeed}`);
    console.log(`[pink hangers] 种子 0..999：挂件两两最小中心距 = ${minHangerDistance.toFixed(4)}，< 1.1 的对数 = ${hangerOverlapPairs}（锚点 + guard 进占用表后随机挂件的空间变紧，只统计不断言——< 1.1 由 describe.each 的 20 种子用例守着）`);
    expect(violations).toEqual([]);
    // 呼吸余量是硬约束而不只是"偏好"：锁字面值，并要求 1000 个种子里最小的 d−r1−r2 真的留够了它（没有球退化到 fallback 候选）
    expect(BALL_BREATHING).toBe(0.08);
    expect(worstBreathingSlack).toBeGreaterThanOrEqual(BALL_BREATHING - 1e-6);
  }, 300000);
  it('大结不被球遮挡：每个 guard 点到任意球心 ≥ ballClearance', () => {
    const violations: string[] = [];
    for (let seed = 0; seed <= 99; seed++) {
      const { balls, groups } = layout(seed);
      for (const h of groups[0]) {
        const guard = guardOf(h);
        for (const b of balls) {
          const d = dist(b.position, guard);
          if (d < clearance - 1e-9) violations.push(`种子 ${seed} 球 (${b.position}) 挡在大结 (${h.position}) 正前方：${d} < ${clearance}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
  it('默认路径不变：不传 options 和 options = {} 结果一致、消耗一致', () => {
    for (const id of ['classic', 'golden_gatsby', 'blue_ocean'] as const) {
      const s = TREE_STYLE_DEFS[id].ornaments;
      const run = (opts?: Parameters<typeof generateOrnamentBalls>[5]) => {
        const rng = createSeededRandom(77);
        let calls = 0;
        const random = () => {
          calls++;
          return rng();
        };
        const hangers = generateTreeHangers(random, s.hangers).flat().map((h) => h.position);
        const balls = generateOrnamentBalls(random, hangers, s.balls, s.ballCount, s.ballRadius, opts);
        return { balls, calls, next: random() };
      };
      const a = run();
      const b = run({});
      expect(b.balls, id).toEqual(a.balls);
      expect(b.calls, id).toBe(a.calls);
      expect(b.next, id).toBe(a.next);
    }
  });
  it('消耗规则：洗牌 47 次 + 每球 1 次半径 + 3 × 候选数；tries 0 时每球只看 1 个候选 = 239 次，且结果和默认路径不同（半径先抽）', () => {
    const run = (opts: { avoidBalls?: boolean; tries?: number }) => {
      const rng = createSeededRandom(0);
      let calls = 0;
      const random = () => {
        calls++;
        return rng();
      };
      const balls = generateOrnamentBalls(random, [], o.balls, o.ballCount, o.ballRadius, opts);
      return { balls, calls };
    };
    expect(o.ballCount).toBe(48);
    const zeroTries = run({ avoidBalls: true, tries: 0 });
    expect(zeroTries.calls).toBe(47 + 48 * (1 + 3));
    // 同一个种子、同一个空 avoid：默认路径先抽位置再抽半径，新路径对调——半径 / 位置都和默认路径对不上
    const legacy = run({});
    expect(legacy.calls).toBe(239);
    expect(zeroTries.balls.map((b) => b.radius)).not.toEqual(legacy.balls.map((b) => b.radius));
    expect(zeroTries.balls.map((b) => b.position)).not.toEqual(legacy.balls.map((b) => b.position));
    // 默认 64 次重采样：每球最多 1 + 64 = 65 个候选
    expect(BALL_SPOT_TRIES).toBe(64);
    const full = run({ avoidBalls: true });
    expect(full.calls).toBeGreaterThanOrEqual(239);
    expect(full.calls).toBeLessThanOrEqual(47 + 48 * (1 + 3 * (BALL_SPOT_TRIES + 1)));
    console.log(`[pink ballAvoidBalls] seed 0：默认 tries 下消耗 ${full.calls} 次 random`);
  }, 60000);
  it('同种子确定性', () => {
    const a = layout(42);
    const b = layout(42);
    expect(b.balls).toEqual(a.balls);
    expect(b.groups).toEqual(a.groups);
    expect(layout(43).balls).not.toEqual(a.balls);
  });
});

// 阶段 C：树形 remap。Pink Velvet 的粒子云、相框位、挂件 / 球的采样点都按 VELVET_TREE_SHAPE 做纵向 + 水平映射；
// 三个老风格不传 shape，采样点、消耗、返回值一字不改
describe('树形 remap（sampleBranchSpot / generateTreeHangers / generateOrnamentBalls 的 shape 参数）', () => {
  const SHAPE = VELVET_TREE_SHAPE;
  it('sampleBranchSpot 第四参：给 shape 时 position.y 落在 [trunkBottomY, crownTopY]、水平距离 = 默认 × 1.034 再外推 0.2、outward 不变；消耗仍是 3 次；传 undefined 和不传等价', () => {
    for (let seed = 0; seed < 200; seed++) {
      const rngA = createSeededRandom(seed), rngB = createSeededRandom(seed), rngC = createSeededRandom(seed);
      let calls = 0;
      const counting = () => { calls++; return rngA(); };
      const shaped = sampleBranchSpot(0.85, 1.0, counting, SHAPE);
      expect(calls).toBe(3);
      const plain = sampleBranchSpot(0.85, 1.0, rngB);
      const viaUndefined = sampleBranchSpot(0.85, 1.0, rngC, undefined);
      expect(viaUndefined).toEqual(plain);
      expect(shaped.position[1]).toBeGreaterThanOrEqual(SHAPE.trunkBottomY - 1e-9);
      expect(shaped.position[1]).toBeLessThanOrEqual(SHAPE.crownTopY + 1e-9);
      // 水平：默认点 (px, pz) 外推 0.2；shaped = (1.034·px, 1.034·pz) 再外推 0.2（同方向）
      expect(shaped.position[0]).toBeCloseTo(plain.position[0] * 1.034 - (plain.outward[0] * 0.2) * 1.034 + plain.outward[0] * 0.2, 9);
      expect(shaped.position[2]).toBeCloseTo(plain.position[2] * 1.034 - (plain.outward[2] * 0.2) * 1.034 + plain.outward[2] * 0.2, 9);
      expect(shaped.outward[0]).toBeCloseTo(plain.outward[0], 12);
      expect(shaped.outward[2]).toBeCloseTo(plain.outward[2], 12);
      expect(shaped.outward[1]).toBe(0);
    }
  });
  it('generateTreeHangers 第四参：Pink Velvet 给 shape 后全部挂件 y ∈ [trunkBottomY, crownTopY]（锚点挂件本来就是）；默认风格传 undefined 结果和消耗都不变', () => {
    const groups = generateTreeHangers(createSeededRandom(11), PINK_VELVET.ornaments.hangers, [], SHAPE);
    for (const h of groups.flat()) {
      expect(h.position[1], `挂件 (${h.position})`).toBeGreaterThanOrEqual(SHAPE.trunkBottomY - 1e-9);
      expect(h.position[1]).toBeLessThanOrEqual(SHAPE.crownTopY + 1e-9);
    }
    // 不给 shape 时随机挂件会采到树干区 y < −4.393（默认树冠底是 −2.5，树干在 [−7, −2.5]）：说明 shape 真的生效了
    const flat = generateTreeHangers(createSeededRandom(11), PINK_VELVET.ornaments.hangers, []);
    const trunkSide = flat.flat().filter((h) => h.position[1] < SHAPE.crownBottomY - 1e-9);
    expect(trunkSide.length).toBeGreaterThan(0);
    for (const id of ['classic', 'golden_gatsby', 'blue_ocean'] as const) {
      const s = TREE_STYLE_DEFS[id].ornaments;
      const run = (shape?: typeof SHAPE) => {
        const rng = createSeededRandom(77);
        let calls = 0;
        const random = () => { calls++; return rng(); };
        const groups = generateTreeHangers(random, s.hangers, [], shape);
        return { groups, calls, next: random() };
      };
      const a = run();
      const b = run(undefined);
      expect(b.groups, id).toEqual(a.groups);
      expect(b.calls, id).toBe(a.calls);
      expect(b.next, id).toBe(a.next);
    }
  });
  it('generateOrnamentBalls 的 options.shape：给 shape 后全部球 y ∈ [trunkBottomY, crownTopY]；默认路径（无 options / options 无 shape）不受影响', () => {
    const o = PINK_VELVET.ornaments;
    const balls = generateOrnamentBalls(createSeededRandom(3), [], o.balls, o.ballCount, o.ballRadius, { avoidBalls: true, shape: SHAPE });
    expect(balls).toHaveLength(o.ballCount);
    for (const b of balls) {
      expect(b.position[1], `球 (${b.position})`).toBeGreaterThanOrEqual(SHAPE.trunkBottomY - 1e-9);
      expect(b.position[1]).toBeLessThanOrEqual(SHAPE.crownTopY + 1e-9);
    }
    for (const id of ['classic', 'golden_gatsby', 'blue_ocean'] as const) {
      const s = TREE_STYLE_DEFS[id].ornaments;
      const run = (opts?: { shape?: typeof SHAPE }) => {
        const rng = createSeededRandom(78);
        const balls = generateOrnamentBalls(rng, [], s.balls, s.ballCount, s.ballRadius, opts);
        return { balls, next: rng() };
      };
      const a = run();
      const b = run({ shape: undefined });
      expect(b.balls, id).toEqual(a.balls);
      expect(b.next, id).toBe(a.next);
    }
  });
});

// 礼物的散开参数：GLB 礼物和 Pink Velvet 的程序化礼盒共用一份。定义在 utils 里让两条渲染路径都从这里拿，组件之间不互相 import
describe('GIFT_SCATTER', () => {
  it('= { up: GIFT_SCATTER_UP, drift: 0 }：礼物在树底要往上抬、静止时不漂', () => {
    expect(GIFT_SCATTER).toEqual({ up: GIFT_SCATTER_UP, drift: 0 });
    expect(GIFT_SCATTER_UP).toBe(1.5);
  });
});

// 未传球体避让参数的旧调用仍按原来的次数消耗 random。
// 数值是加 anchors / occupied / options 三个参数之前、在 6e2b3ee 上实测的（链要和 Scene 一致：相框位也要喂给球，blue_ocean 会因此多重采样）
const BASELINE_CALLS = {
  classic: { 2027: 727, 7: 703 },
  golden_gatsby: { 2027: 837, 7: 861 },
  blue_ocean: { 2027: 907, 7: 856 },
};
describe('兼容未开启球体互避的旧调用（锁改前的随机消耗）', () => {
  const count = (id: TreeStyle, seed: number) => {
    const s = TREE_STYLE_DEFS[id].ornaments;
    const rng = createSeededRandom(seed);
    let calls = 0;
    const random = () => {
      calls++;
      return rng();
    };
    // 旧调用会传挂件和相框位置，省略第六个参数。
    const frameSlots = generateFrameSlots(random);
    generateGifts(random, s.gifts);
    const occupied = generateTreeHangers(random, s.hangers).flat().map((h) => h.position);
    generateOrnamentBalls(random, [...occupied, ...frameSlots.map((f) => f.position)], s.balls, s.ballCount, s.ballRadius);
    return calls;
  };
  it('classic / golden_gatsby / blue_ocean 在 seed 2027 / 7 下的整链消耗', () => {
    console.log(`[baseline] classic 2027=${count('classic', 2027)} 7=${count('classic', 7)}；gatsby 2027=${count('golden_gatsby', 2027)} 7=${count('golden_gatsby', 7)}；ocean 2027=${count('blue_ocean', 2027)} 7=${count('blue_ocean', 7)}`);
    expect(count('classic', 2027)).toBe(BASELINE_CALLS.classic[2027]);
    expect(count('classic', 7)).toBe(BASELINE_CALLS.classic[7]);
    expect(count('golden_gatsby', 2027)).toBe(BASELINE_CALLS.golden_gatsby[2027]);
    expect(count('golden_gatsby', 7)).toBe(BASELINE_CALLS.golden_gatsby[7]);
    expect(count('blue_ocean', 2027)).toBe(BASELINE_CALLS.blue_ocean[2027]);
    expect(count('blue_ocean', 7)).toBe(BASELINE_CALLS.blue_ocean[7]);
  });
});
