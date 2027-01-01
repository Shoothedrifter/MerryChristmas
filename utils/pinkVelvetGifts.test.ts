import { describe, expect, it } from 'vitest';
import { GIFT_OUTER_LIMIT, TREE_BASE_Y } from './ornaments';
import { PINK_VELVET } from './treeStyles';
import { createSeededRandom } from './seededRandom';
import {
  VELVET_GIFT_COUNT, VELVET_GIFT_INNER_COUNT, VELVET_GIFT_LID_TOP_RATIO, VELVET_GIFT_OUTER_COUNT,
  VELVET_GIFT_SHAPE, VELVET_GIFT_STACK_COUNT,
  generateVelvetGifts, giftFootprint, obbIntersects2D,
  type Footprint2D, type VelvetGift,
} from './pinkVelvetGifts';

// 原型（docs/Pink_Velvet_Handoff/targets/Pink_Velvet.html 第 265–269 行）的数值，html 单位 ×11。
// 这里写字面值而不是读 VELVET_GIFT_SHAPE：常量和算法分开锁，谁改了哪一边都会在这里挂
const TAU = 2 * Math.PI;
const OUTER_COUNT = 16;
const INNER_COUNT = 7;
const STACK_COUNT = 5;
const INNER_FIRST = OUTER_COUNT;
const STACK_FIRST = INNER_FIRST + INNER_COUNT;
const OUTER_RADIUS = 4.279; // 0.389 × 11
const INNER_RADIUS = 2.145; // 0.195 × 11
const OUTER_WIDTH: readonly [number, number] = [0.759, 1.122]; // 0.069 + 0.033·rand
const OUTER_HEIGHT: readonly [number, number] = [0.495, 1.089]; // 0.045 + 0.054·rand
const INNER_DIMS: readonly [number, number, number] = [1.21, 1.133, 1.016];
const STACK_DIMS: readonly [number, number, number] = [0.726, 0.55, 0.61];
const DEPTH_RATIO = 0.84;
const ANGLE_OFFSET = 0.05;
const INNER_PHASE = 0.035 * TAU; // 内圈在 360°/7 等分之上多转 12.6°
const YAW_JITTER = 0.41;
const PAPER_CYCLE = [0, 1, 2, 0, 3, 2, 1];
const SEEDS_0_999 = Array.from({ length: 1000 }, (_, i) => i);

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 第 i 个盒的方位角 a：外圈转 i/16 圈、内圈 / 叠盒转 (i−16)%7 / 7 圈再多转 innerPhase，整体再加 angleOffset */
const azimuth = (i: number): number => {
  const inner = i >= INNER_FIRST;
  const turns = inner ? ((i - INNER_FIRST) % INNER_COUNT) / INNER_COUNT : i / OUTER_COUNT;
  return turns * TAU + (inner ? INNER_PHASE : 0) + ANGLE_OFFSET;
};
/** atan2 的值域是 (−π, π]，而 a 会超过 π：把差 wrap 回 (−π, π] 再比 */
const expectAngle = (actual: number, expected: number, label: string) => {
  const diff = actual - expected;
  expect(diff - TAU * Math.round(diff / TAU), label).toBeCloseTo(0, 9);
};
/** 盒身在 XZ 平面的四个角：和渲染层 euler.set(0, yaw, 0) 同一个约定——局部 X → (cos, −sin)、局部 Z → (sin, cos) */
const corners = (f: Footprint2D): [number, number][] => {
  const c = Math.cos(f.yaw);
  const s = Math.sin(f.yaw);
  return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([p, q]) => [f.x + p * f.hw * c + q * f.hd * s, f.z - p * f.hw * s + q * f.hd * c]);
};
const footprint = (x: number, z: number, hw: number, hd: number, yaw: number): Footprint2D => ({ x, z, hw, hd, yaw });

describe('VELVET_GIFT_SHAPE', () => {
  it('原型几何（html ×11）的字面值——只有布局字段，渲染层的比例在 utils/velvetGiftGeometry.ts（谁改了这里会挂）', () => {
    expect(VELVET_GIFT_SHAPE).toEqual({
      outerRadius: 4.279, innerRadius: 2.145,
      outerWidth: [0.759, 1.122], outerHeight: [0.495, 1.089],
      innerDims: [1.21, 1.133, 1.016], stackDims: [0.726, 0.55, 0.61],
      depthRatio: 0.84, angleOffset: 0.05, innerPhase: 0.035 * 2 * Math.PI, yawJitter: 0.41,
    });
  });
  it('以光带底半径 R = 6.5 为标尺：外圈 0.657R、内圈 0.329R', () => {
    expect(VELVET_GIFT_SHAPE.outerRadius / 6.5).toBeCloseTo(0.657, 2);
    expect(VELVET_GIFT_SHAPE.innerRadius / 6.5).toBeCloseTo(0.329, 2);
  });
  it('盒盖上表面比例 1.012（盒中心 .406 + 半盖高 .106 + 半盒高 .5）：布局靠它把叠盒放到盒盖上', () => {
    expect(VELVET_GIFT_LID_TOP_RATIO).toBe(1.012);
  });
});

describe('generateVelvetGifts', () => {
  const gifts = generateVelvetGifts(createSeededRandom(2026));
  const outer = gifts.slice(0, OUTER_COUNT);
  const inner = gifts.slice(INNER_FIRST, STACK_FIRST);
  const stack = gifts.slice(STACK_FIRST);

  it('数量：28 = 外圈 16 + 内圈 7 + 叠盒 5；index 顺次、ring 按段', () => {
    expect([VELVET_GIFT_COUNT, VELVET_GIFT_OUTER_COUNT, VELVET_GIFT_INNER_COUNT, VELVET_GIFT_STACK_COUNT]).toEqual([28, 16, 7, 5]);
    expect(VELVET_GIFT_OUTER_COUNT + VELVET_GIFT_INNER_COUNT + VELVET_GIFT_STACK_COUNT).toBe(VELVET_GIFT_COUNT);
    expect(gifts).toHaveLength(28);
    expect(gifts.map((g) => g.index)).toEqual(Array.from({ length: 28 }, (_, i) => i));
    expect(gifts.map((g) => g.ring)).toEqual([
      ...Array<string>(16).fill('outer'), ...Array<string>(7).fill('inner'), ...Array<string>(5).fill('stack'),
    ]);
  });

  it('确定性：同种子 toStrictEqual，不同种子不同', () => {
    expect(generateVelvetGifts(createSeededRandom(2026))).toStrictEqual(gifts);
    expect(generateVelvetGifts(createSeededRandom(2027))).not.toEqual(gifts);
  });

  it('外圈：中心半径 4.279、方位角 i·π/8 + 0.05、宽 0.759–1.122 / 高 0.495–1.089 / 深 = 0.84·宽、盒底贴地 y = −7、无 parent、结蝴蝶结', () => {
    expect(TREE_BASE_Y).toBe(-7);
    outer.forEach((g, i) => {
      expect(Math.hypot(g.position[0], g.position[2]), `#${i} 半径`).toBeCloseTo(OUTER_RADIUS, 9);
      expectAngle(Math.atan2(g.position[0], g.position[2]), (i * Math.PI) / 8 + ANGLE_OFFSET, `#${i} 方位角`);
      expect(g.dims[0], `#${i} 宽`).toBeGreaterThanOrEqual(OUTER_WIDTH[0] - 1e-9);
      expect(g.dims[0], `#${i} 宽`).toBeLessThanOrEqual(OUTER_WIDTH[1] + 1e-9);
      expect(g.dims[1], `#${i} 高`).toBeGreaterThanOrEqual(OUTER_HEIGHT[0] - 1e-9);
      expect(g.dims[1], `#${i} 高`).toBeLessThanOrEqual(OUTER_HEIGHT[1] + 1e-9);
      expect(g.dims[2], `#${i} 深`).toBeCloseTo(DEPTH_RATIO * g.dims[0], 12);
      expect(g.position[1], `#${i} y`).toBe(TREE_BASE_Y);
      expect(g.parent).toBeNull();
      expect(g.hasBow).toBe(true);
    });
  });

  it('内圈：中心半径 2.145、方位角 (i−16)·2π/7 + 0.05 + 0.035·2π、dims 精确 [1.21, 1.133, 1.016]、盒底贴地、无 parent', () => {
    inner.forEach((g, k) => {
      expect(Math.hypot(g.position[0], g.position[2]), `#${g.index} 半径`).toBeCloseTo(INNER_RADIUS, 9);
      expectAngle(Math.atan2(g.position[0], g.position[2]), (k * TAU) / INNER_COUNT + ANGLE_OFFSET + INNER_PHASE, `#${g.index} 方位角`);
      expect(g.dims, `#${g.index} dims`).toEqual(INNER_DIMS);
      expect(g.position[1]).toBe(TREE_BASE_Y);
      expect(g.parent).toBeNull();
    });
  });

  it('叠盒：dims 精确 [0.726, 0.55, 0.61]，parent 在内圈 16–22 且 5 个互不相同，x/z 和 parent 重合，y = parent.y + 1.012 × 1.133（坐在盒盖上表面）', () => {
    const parents = stack.map((g) => g.parent);
    expect(new Set(parents).size).toBe(STACK_COUNT);
    stack.forEach((g, k) => {
      expect(g.dims, `叠盒 ${k} dims`).toEqual(STACK_DIMS);
      expect(g.parent, `叠盒 ${k} parent`).not.toBeNull();
      expect(g.parent).toBeGreaterThanOrEqual(INNER_FIRST);
      expect(g.parent).toBeLessThan(STACK_FIRST);
      const p = gifts[g.parent!];
      expect(p.ring).toBe('inner');
      expect(g.position[0], `叠盒 ${k} x`).toBeCloseTo(p.position[0], 12);
      expect(g.position[2], `叠盒 ${k} z`).toBeCloseTo(p.position[2], 12);
      // 字面值 1.012（盒中心 .406 + 半盖高 .106 + 半盒高 .5）：不读常量，谁改了常量会在这里挂
      expect(g.position[1], `叠盒 ${k} y`).toBeCloseTo(p.position[1] + 1.012 * INNER_DIMS[1], 12);
      expect(g.hasBow).toBe(true);
    });
  });

  it('hasBow：被叠盒盖住顶面的 5 个底盒 false，其余 23 个 true', () => {
    const covered = new Set(stack.flatMap((g) => (g.parent === null ? [] : [g.parent])));
    for (const g of gifts) expect(g.hasBow, `#${g.index}`).toBe(covered.has(g.index) ? false : true);
    expect(gifts.filter((g) => !g.hasBow).map((g) => g.index)).toEqual([...covered].sort((a, b) => a - b));
  });

  it('朝向：每个盒 rotationY ∈ [a − 0.41, a + 0.41]（a = 自身方位角；叠盒坐在底盒上，以 parent 的方位角为基准），且确实都在抖（没有哪个恰好等于方位角）', () => {
    const base = (g: VelvetGift) => (g.parent === null ? azimuth(g.index) : azimuth(g.parent));
    for (const g of gifts) {
      const a = base(g);
      expect(g.rotationY, `#${g.index}`).toBeGreaterThanOrEqual(a - YAW_JITTER - 1e-9);
      expect(g.rotationY, `#${g.index}`).toBeLessThanOrEqual(a + YAW_JITTER + 1e-9);
    }
    expect(gifts.filter((g) => Math.abs(g.rotationY - base(g)) > 1e-6)).toHaveLength(28);
  });

  it('叠盒和底盒同一朝向基准：每个叠盒的 rotationY − parent 的方位角 ∈ [−0.41, 0.41]，而不是自己下标的方位角', () => {
    // 原型 parent 写死 16+k、叠盒方位角按 (i−16)%7 算，两者恰好相等；这里 parent 按种子洗牌，所以不能再用自己的下标算
    stack.forEach((g) => {
      const diff = g.rotationY - azimuth(g.parent!);
      expect(diff, `叠盒 ${g.index}`).toBeGreaterThanOrEqual(-YAW_JITTER - 1e-9);
      expect(diff, `叠盒 ${g.index}`).toBeLessThanOrEqual(YAW_JITTER + 1e-9);
    });
    // 有区分度：这个种子里至少有一个叠盒的下标方位角和 parent 的差超出了 jitter 区间，按自己下标算的实现会挂
    expect(stack.some((s) => Math.abs(azimuth(s.index) - azimuth(s.parent!)) > 2 * YAW_JITTER)).toBe(true);
  });

  it('包装纸 paper = [0,1,2,0,3,2,1][i%7]（→ PINK_VELVET gifts[0] 的 #B04167 / #FFF1EF / #E7A4B7 / #194445）、缎带 ribbon = i%3===1 ? 1 : 0', () => {
    expect(gifts.map((g) => g.paper)).toEqual(Array.from({ length: 28 }, (_, i) => PAPER_CYCLE[i % 7]));
    expect(gifts.map((g) => g.ribbon)).toEqual(Array.from({ length: 28 }, (_, i) => (i % 3 === 1 ? 1 : 0)));
    expect(PINK_VELVET.ornaments.gifts[0].map((p) => p.hex)).toEqual(['#B04167', '#FFF1EF', '#E7A4B7', '#194445']);
    for (const g of gifts) {
      expect(g.paper, `#${g.index} paper`).toBeGreaterThanOrEqual(0);
      expect(g.paper, `#${g.index} paper`).toBeLessThan(PINK_VELVET.ornaments.gifts[0].length);
      expect([0, 1], `#${g.index} ribbon`).toContain(g.ribbon);
    }
  });

  it('随机消耗的顺序：外圈每盒 w、h、yaw 各一次，内圈 / 叠盒只有 yaw，最后 6 次 Fisher–Yates 洗 [16..22]——按流回放逐个核对', () => {
    const random = createSeededRandom(99);
    const out = generateVelvetGifts(createSeededRandom(99));
    for (let i = 0; i < STACK_FIRST; i++) {
      if (i < INNER_FIRST) {
        const w = lerp(OUTER_WIDTH[0], OUTER_WIDTH[1], random());
        const h = lerp(OUTER_HEIGHT[0], OUTER_HEIGHT[1], random());
        expect(out[i].dims[0], `#${i} 宽`).toBeCloseTo(w, 10);
        expect(out[i].dims[1], `#${i} 高`).toBeCloseTo(h, 10);
        expect(out[i].dims[2], `#${i} 深`).toBeCloseTo(DEPTH_RATIO * w, 10);
      }
      expect(out[i].rotationY, `#${i} rotationY`).toBeCloseTo(azimuth(i) + random() * 0.82 - 0.41, 10);
    }
    // 叠盒每盒先抽 1 个抖动（±0.41 内），朝向要等洗牌定了 parent 再算：parent 的方位角 + 自己的抖动
    const stackJitter = Array.from({ length: STACK_COUNT }, () => random() * 0.82 - 0.41);
    const order = Array.from({ length: INNER_COUNT }, (_, k) => INNER_FIRST + k);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    out.slice(STACK_FIRST).forEach((g, k) => {
      expect(g.rotationY, `叠盒 ${k}`).toBeCloseTo(azimuth(order[k]) + stackJitter[k], 10);
      expect(g.parent, `叠盒 ${k} parent`).toBe(order[k]);
    });
  });

  it('种子 0..999：23 个地面盒两两 OBB 不相交（每种子 253 对）', () => {
    const hits: string[] = [];
    let pairs = 0;
    for (const seed of SEEDS_0_999) {
      const fps = generateVelvetGifts(createSeededRandom(seed)).slice(0, STACK_FIRST).map(giftFootprint);
      for (let i = 0; i < fps.length; i++)
        for (let j = i + 1; j < fps.length; j++) {
          pairs++;
          if (obbIntersects2D(fps[i], fps[j])) hits.push(`种子 ${seed}：盒 ${i} 和 ${j} 相交`);
        }
    }
    expect(hits).toEqual([]);
    expect(pairs).toBe(SEEDS_0_999.length * (STACK_FIRST * (STACK_FIRST - 1)) / 2);
  });

  it('种子 0..999：外圈盒含对角的最远角半径 ≤ GIFT_OUTER_LIMIT（6.5），且离上限还有余量（中心 4.279 + 半对角）', () => {
    expect(GIFT_OUTER_LIMIT).toBe(6.5);
    let maxRadius = 0;
    for (const seed of SEEDS_0_999) {
      for (const g of generateVelvetGifts(createSeededRandom(seed)).slice(0, OUTER_COUNT)) {
        const r = Math.max(...corners(giftFootprint(g)).map(([cx, cz]) => Math.hypot(cx, cz)));
        maxRadius = Math.max(maxRadius, r);
        expect(r, `种子 ${seed} #${g.index}`).toBeLessThanOrEqual(GIFT_OUTER_LIMIT);
      }
    }
    // 这条断言要有区分度：真实值在 4.279 + 半对角（≤ hypot(0.561, 0.471) ≈ 0.73）附近
    expect(maxRadius).toBeGreaterThan(OUTER_RADIUS);
    expect(maxRadius).toBeLessThan(5.2);
  });
});

describe('随机消耗次数', () => {
  it('任意种子恰好 66 次 = 外圈 16×3 + 内圈 7 + 叠盒 5 + 洗牌 (7−1)', () => {
    for (const seed of [0, 1, 2, 7, 42, 999, 2026, 123456]) {
      let count = 0;
      const random = createSeededRandom(seed);
      generateVelvetGifts(() => {
        count++;
        return random();
      });
      expect(count, `种子 ${seed}`).toBe(66);
    }
    expect(VELVET_GIFT_OUTER_COUNT * 3 + VELVET_GIFT_INNER_COUNT + VELVET_GIFT_STACK_COUNT + (VELVET_GIFT_INNER_COUNT - 1)).toBe(66);
  });
});

describe('giftFootprint', () => {
  it('中心 = 盒底中心的 x/z、半宽 = dims.x / 2、半深 = dims.z / 2、yaw = rotationY；不含盒高和盒盖 4% 的凸出', () => {
    const g: VelvetGift = { index: 3, ring: 'outer', position: [1.5, TREE_BASE_Y, -2.25], dims: [0.8, 0.5, 0.672], rotationY: 0.3, parent: null, paper: 0, ribbon: 0, hasBow: true };
    expect(giftFootprint(g)).toEqual({ x: 1.5, z: -2.25, hw: 0.4, hd: 0.336, yaw: 0.3 });
  });
});

describe('obbIntersects2D', () => {
  it('轴对齐：重叠 → true，分离 → false（x / z 两个方向各试一次）', () => {
    expect(obbIntersects2D(footprint(0, 0, 1, 1, 0), footprint(1, 0, 1, 1, 0))).toBe(true);
    expect(obbIntersects2D(footprint(0, 0, 1, 1, 0), footprint(3, 0, 1, 1, 0))).toBe(false);
    expect(obbIntersects2D(footprint(0, 0, 1, 1, 0), footprint(0, 0.5, 1, 1, 0))).toBe(true);
    expect(obbIntersects2D(footprint(0, 0, 1, 1, 0), footprint(0, 2.5, 1, 1, 0))).toBe(false);
  });
  it('同样大小、中心相同、一个转 45°：相交', () => {
    expect(obbIntersects2D(footprint(0, 0, 1, 1, 0), footprint(0, 0, 1, 1, Math.PI / 4))).toBe(true);
  });
  it('相切不算相交：中心相距恰好 hw 之和 → false，再凑近 1e-6 才 → true（投影恰好碰到就按分离处理）', () => {
    expect(obbIntersects2D(footprint(0, 0, 1, 1, 0), footprint(2, 0, 1, 1, 0))).toBe(false);
    expect(obbIntersects2D(footprint(0, 0, 1, 1, 0), footprint(2 - 1e-6, 0, 1, 1, 0))).toBe(true);
  });
  it('两边都转过的盒子：靠得近 → true，拉开 → false', () => {
    expect(obbIntersects2D(footprint(0, 0, 1, 1, 0.3), footprint(1.2, 0.3, 1, 1, -0.5))).toBe(true);
    expect(obbIntersects2D(footprint(0, 0, 1, 1, 0.3), footprint(3.5, 0, 1, 1, -0.5))).toBe(false);
  });
  it('只在斜轴上分离的例子：沿世界 x / z 轴的投影都重叠，靠转了 45° 的那条对角线轴才分开', () => {
    // 菱形（转 45° 的单位盒，|x| + |z| ≤ √2）和 (1.2, 1.2) 处的小方块：最近角 (0.9, 0.9) 的 |x| + |z| = 1.8 > √2
    expect(obbIntersects2D(footprint(0, 0, 1, 1, Math.PI / 4), footprint(1.2, 1.2, 0.3, 0.3, 0))).toBe(false);
    // 挪到 (0.9, 0.9) 就真的碰上了
    expect(obbIntersects2D(footprint(0, 0, 1, 1, Math.PI / 4), footprint(0.9, 0.9, 0.3, 0.3, 0))).toBe(true);
  });
  it('轴的约定和渲染层一致（three.js 绕 y 轴转：局部 X → (cos, −sin)）：宽 2 深 0.5 的长条转 45°，长轴落在 (1, −1) 上', () => {
    // 渲染层用 euler.set(0, rotationY, 0)，局部 X 转到 (cos yaw, 0, −sin yaw)。转 45° 时宽边沿 (1, −1)：
    // (1.2, −1.2) 沿长轴（投影 1.7 < 2）→ 相交；(1.2, 1.2) 在短轴那侧（投影 1.7 > 0.5 + 小盒半径）→ 不相交。
    // 平面数学的转法（局部 X → (cos, +sin)）会把长轴摆到 (1, 1) 上，两条结果正好反过来
    expect(obbIntersects2D(footprint(0, 0, 2, 0.5, Math.PI / 4), footprint(1.2, -1.2, 0.3, 0.3, 0))).toBe(true);
    expect(obbIntersects2D(footprint(0, 0, 2, 0.5, Math.PI / 4), footprint(1.2, 1.2, 0.3, 0.3, 0))).toBe(false);
  });
});
