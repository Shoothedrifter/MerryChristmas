import { describe, expect, it } from 'vitest';
import { PINK_VELVET, TREE_STYLE_DEFS } from './treeStyles';
import { VELVET_TREE_SHAPE, remapTreePoint, remapTreeY, type TreeShape } from './treeShape';

// 原型 docs/Pink_Velvet_Handoff/targets/Pink_Velvet.html L199–203 的粒子映射，独立转录：
// 项目粒子 y → html：y < −2.5 ? −.448 + (y + 2.5)·.05 : (y − 6.3)·.112 + .537；再 local：−7 + 11·(y_html + .685)
const protoY = (y: number): number => {
  const h = y < -2.5 ? -0.448 + (y + 2.5) * 0.05 : (y - 6.3) * 0.112 + 0.537;
  return -7 + 11 * (h + 0.685);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

describe('VELVET_TREE_SHAPE', () => {
  it('字面值：树冠底 −4.39、树冠顶 6.442、树干底 −6.87、水平 ×1.034（原型 html 映射 ×11），Pink Velvet 的 shape 就是它', () => {
    expect(VELVET_TREE_SHAPE).toEqual({ crownBottomY: -4.393, crownTopY: 6.442, trunkBottomY: -6.868, radiusScale: 1.034 });
    expect(PINK_VELVET.shape).toBe(VELVET_TREE_SHAPE);
  });
});

describe('remapTreeY', () => {
  it('不给 shape 时原样返回', () => {
    for (const y of [-7, -4.75, -2.5, 0, 1.9, 6.3]) expect(remapTreeY(y), `${y}`).toBe(y);
  });
  it('端点：树干底 −7 → −6.87、树冠底 −2.5 → −4.39（两段在这里接上）、树冠顶 6.3 → 6.442', () => {
    expect(remapTreeY(-7, VELVET_TREE_SHAPE)).toBeCloseTo(-6.868, 10);
    expect(remapTreeY(-2.5, VELVET_TREE_SHAPE)).toBeCloseTo(-4.393, 10);
    expect(remapTreeY(6.3, VELVET_TREE_SHAPE)).toBeCloseTo(6.442, 10);
  });
  it('分段线性：树干 [−7, −2.5] 压到 [−6.87, −4.39]、树冠 [−2.5, 6.3] 拉到 [−4.39, 6.442]', () => {
    expect(remapTreeY(-4.75, VELVET_TREE_SHAPE)).toBeCloseTo(lerp(-6.868, -4.393, 0.5), 10);
    expect(remapTreeY(-3.5, VELVET_TREE_SHAPE)).toBeCloseTo(lerp(-6.868, -4.393, 3.5 / 4.5), 10);
    expect(remapTreeY(1.9, VELVET_TREE_SHAPE)).toBeCloseTo(lerp(-4.393, 6.442, 0.5), 10);
    expect(remapTreeY(0, VELVET_TREE_SHAPE)).toBeCloseTo(lerp(-4.393, 6.442, 2.5 / 8.8), 10);
  });
  it('单调递增：树底到树顶采样 200 个点，前一个 ≤ 后一个', () => {
    let prev = -Infinity;
    for (let i = 0; i <= 200; i++) {
      const y = -7 + (13.3 * i) / 200;
      const r = remapTreeY(y, VELVET_TREE_SHAPE);
      expect(r).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = r;
    }
  });
  it('和原型公式一致：−7..6.3 采样 40 个点，|Δ| < 1e-2（原型在 −2.5 处自己就不连续——树干段端点 −.448、树冠段起点 −.4486，跳 .0066；这里取连续，所以树冠段最多差 .0065）', () => {
    for (let i = 0; i <= 40; i++) {
      const y = -7 + (13.3 * i) / 40;
      expect(Math.abs(remapTreeY(y, VELVET_TREE_SHAPE) - protoY(y)), `y = ${y}`).toBeLessThan(1e-2);
    }
    // 树干段是精确的（不含 −2.5 这个端点：原型在那里跳到树冠段）
    for (let i = 0; i < 20; i++) {
      const y = -7 + (4.5 * i) / 20;
      expect(Math.abs(remapTreeY(y, VELVET_TREE_SHAPE) - protoY(y)), `y = ${y}`).toBeLessThan(1e-9);
    }
  });
  it('自定义 shape：树冠底抬到 −3 时，−2.5 → −3、树干中点在 [−7, −3] 的中点', () => {
    const s: TreeShape = { ...VELVET_TREE_SHAPE, crownBottomY: -3, trunkBottomY: -7 };
    expect(remapTreeY(-2.5, s)).toBeCloseTo(-3, 10);
    expect(remapTreeY(-4.75, s)).toBeCloseTo(-5, 10);
    expect(remapTreeY(6.3, s)).toBeCloseTo(VELVET_TREE_SHAPE.crownTopY, 10);
  });
});

describe('remapTreePoint', () => {
  it('不给 shape 时返回同一个数组引用（零拷贝）', () => {
    const p: [number, number, number] = [1, -2, 3];
    expect(remapTreePoint(p)).toBe(p);
  });
  it('给 shape：水平 × radiusScale、y 走 remapTreeY，返回新数组', () => {
    const p: [number, number, number] = [2, -4.75, -1];
    const r = remapTreePoint(p, VELVET_TREE_SHAPE);
    expect(r).not.toBe(p);
    expect(r[0]).toBeCloseTo(2 * 1.034, 10);
    expect(r[2]).toBeCloseTo(-1.034, 10);
    expect(r[1]).toBeCloseTo(lerp(-6.868, -4.393, 0.5), 10);
  });
});

describe('其他三个风格没有 shape', () => {
  it('classic / golden_gatsby / blue_ocean 的 shape 都是 undefined（渲染层走默认路径）', () => {
    for (const id of ['classic', 'golden_gatsby', 'blue_ocean'] as const) expect(TREE_STYLE_DEFS[id].shape, id).toBeUndefined();
  });
});
