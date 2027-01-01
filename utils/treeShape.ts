// 树形：把粒子云的默认形状（particleDistribution 的 y ∈ [−7, 6.3]，树干 [−7, −2.5]、树冠 [−2.5, 6.3]）整体映射到另一个形状。
// 为什么需要：Pink Velvet 的原型把项目的粒子点做了纵向重映射——树干压扁 ×0.55、树冠拉长 ×1.232、树冠底从 −2.5 降到 −4.39——
// 树冠因此下沉、和树底的礼盒之间不再有大段空隙。这里在消费侧做映射（不改 particleDistribution，不消耗 random）：
// 粒子属性、相框位、挂件 / 球的采样点都过同一个 remapTreePoint，三者永远在同一棵树上。
// 数值来源：原型 Pink_Velvet.html L199–203 的 y → html 映射再 local()（见 treeShape.test.ts 的 protoY），treeShape.test.ts 逐点核对
// 带 .js 后缀：本模块被 treeStyles.ts 引用、treeStyles 在 server/handlers 的 import 链上（Vercel ESM Functions 不解析扩展名）
import { TREE_TOP_Y, TRUNK_TOP_Y } from './particleDistribution.js';

/** 树干底的 y：particleDistribution 采样树干时用的字面量（第 113 行 `-7 + random() * …`），和 ornaments 的 TREE_BASE_Y 同值；那边没导出，这里不能 import（会循环） */
const TRUNK_BASE_Y = -7;

export interface TreeShape {
  /** 树冠底（原 TRUNK_TOP_Y −2.5 映射到的高度） */
  crownBottomY: number;
  /** 树冠顶（原 TREE_TOP_Y 6.3 映射到的高度） */
  crownTopY: number;
  /** 树干底（原 TREE_BASE_Y −7 映射到的高度） */
  trunkBottomY: number;
  /** 水平半径的缩放 */
  radiusScale: number;
}

export const VELVET_TREE_SHAPE: TreeShape = {
  crownBottomY: -4.393, crownTopY: 6.442, trunkBottomY: -6.868,
  radiusScale: 1.034,
};

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** 纵向映射：树干段 [TREE_BASE_Y, TRUNK_TOP_Y] → [trunkBottomY, crownBottomY]，树冠段 [TRUNK_TOP_Y, TREE_TOP_Y] → [crownBottomY, crownTopY]，分段线性。不给 shape 原样返回 */
export function remapTreeY(y: number, shape?: TreeShape): number {
  if (!shape) return y;
  return y < TRUNK_TOP_Y
    ? lerp(shape.trunkBottomY, shape.crownBottomY, (y - TRUNK_BASE_Y) / (TRUNK_TOP_Y - TRUNK_BASE_Y))
    : lerp(shape.crownBottomY, shape.crownTopY, (y - TRUNK_TOP_Y) / (TREE_TOP_Y - TRUNK_TOP_Y));
}

/** 三维映射：y 走 remapTreeY、水平 × radiusScale。不给 shape 返回同一个数组引用（零拷贝，默认路径的 TypedArray 写入不受影响） */
export function remapTreePoint(p: readonly [number, number, number], shape?: TreeShape): [number, number, number] {
  if (!shape) return p as [number, number, number];
  return [p[0] * shape.radiusScale, remapTreeY(p[1], shape), p[2] * shape.radiusScale];
}
