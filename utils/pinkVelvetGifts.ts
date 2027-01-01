// Pink Velvet 专属的程序化礼盒布局（阶段 A：纯函数层；渲染在 components/VelvetGifts.tsx，单位盒的几何和实例矩阵在 utils/velvetGiftGeometry.ts）。
// 为什么不沿用 generateGifts：那条路径输出的 gift.scale = 缩放 × GLB 盒身尺寸，而 components/Ornaments.tsx 的 writeGifts
// 又把它当矩阵缩放乘到已经是盒身尺寸的 GLB 上，纸高只剩 72% / 85% / 38%、叠盒悬空。这个 bug 四风格同病，但只能给 Pink Velvet 修，
// 所以 PV 换成"程序化单位盒 + InstancedMesh"：这里直接输出盒身尺寸 dims，渲染层拿它当矩阵缩放、几何原点在盒底中心。
// 三个老风格的随机流不经过这里（components/Ornaments.tsx 只在风格填了 giftLayout 时才调 generateVelvetGifts），它们的消耗次数和顺序一字不改。
import { TREE_BASE_Y } from './ornaments';

export const VELVET_GIFT_COUNT = 28;
export const VELVET_GIFT_OUTER_COUNT = 16;
export const VELVET_GIFT_INNER_COUNT = 7;
export const VELVET_GIFT_STACK_COUNT = 5;
/**
 * 盒盖上表面离盒底 = 盒高 × 这个比例：盒盖是套在盒身上部的环带，中心在 0.406h、高 0.212h
 *（原型 cube(0, h·.406, 0, w·1.04, h·.212, d·1.04)），顶面 = 0.406 + 0.106 = 0.512（相对盒中心）→ 1.012 相对盒底。
 * 叠盒按它求放置高度，原型那个固定的 .11 偏移是画面参考，照搬会悬空。
 * 渲染层的盒盖几何（velvetGiftGeometry.ts）也从它推中心高度，叠盒落座和盖子顶面永远是同一个数
 */
export const VELVET_GIFT_LID_TOP_RATIO = 1.012;
/** 布局参数（原型几何，html 单位 ×11）；盒盖 / 缎带 / 结的比例是渲染层的事，在 utils/velvetGiftGeometry.ts */
export const VELVET_GIFT_SHAPE = {
  outerRadius: 4.279, innerRadius: 2.145, // 0.389 / 0.195 × 11；以光带底半径 R=6.5 为标尺是 0.657R / 0.329R
  outerWidth: [0.759, 1.122] as const, // 0.069 + 0.033·rand
  outerHeight: [0.495, 1.089] as const, // 0.045 + 0.054·rand
  innerDims: [1.21, 1.133, 1.016] as const, // 0.11 / 0.103 / 0.0924
  stackDims: [0.726, 0.55, 0.61] as const, // 0.066 / 0.05 / 0.0554
  depthRatio: 0.84,
  angleOffset: 0.05, // 外圈起始角（rad）
  innerPhase: 0.035 * 2 * Math.PI, // 内圈在 360°/7 等分之上多转 12.6°
  yawJitter: 0.41, // 朝向 = 径向 ± 0.41 rad
};

export type VelvetGiftRing = 'outer' | 'inner' | 'stack';

export interface VelvetGift {
  /** 0–15 外圈、16–22 内圈、23–27 叠盒 */
  index: number;
  ring: VelvetGiftRing;
  /** 盒底中心（树局部坐标）：地面盒 y = TREE_BASE_Y，叠盒 y = 底盒盒盖上表面 */
  position: [number, number, number];
  /** 盒身宽 / 高 / 深（渲染层直接作矩阵缩放） */
  dims: [number, number, number];
  rotationY: number;
  /** 叠盒坐在哪个内圈盒上 */
  parent: number | null;
  /** 包装纸索引 0–3 → 风格 gifts[0][paper].hex（#B04167 / #FFF1EF / #E7A4B7 / #194445 的顺序正好一致） */
  paper: number;
  /** 缎带索引 0–1（0 = #FFE2C6，1 = #C55C82，色值由风格的 giftRibbons 给，函数本身不含颜色） */
  ribbon: number;
  /** 被叠盒盖住顶面的底盒不结蝴蝶结（避开被盖住的结） */
  hasBow: boolean;
}

const TAU = 2 * Math.PI;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
// 包装纸循环（原型 [0,1,2,0,3,2,1][i%7]）：i = 0..27 转四轮，四张纸都出现
const PAPER_CYCLE = [0, 1, 2, 0, 3, 2, 1] as const;

/**
 * 28 个礼盒的布局：外圈 16 个中小盒、内圈 7 个大盒、5 个小盒坐在内圈大盒的盒盖上。
 * 算法照原型第 265–269 行搬到项目单位。每次调用恰好消耗 random 66 次，顺序固定，调用方按 seed 播种就能重现：
 *   外圈 16 ×（宽、高、朝向 3 次）= 48 → 内圈 7 ×（朝向 1 次）= 7 → 叠盒 5 ×（朝向 1 次）= 5 → 洗牌 [16..22] 6 次 = 66。
 * 洗牌放在全部朝向之后、作为独立的一步（Fisher–Yates 7 个元素恰好 6 次）：前 5 个依次作 23..27 的 parent，
 * 原型是写死 16..20，这里按 seed 受约束随机，同一棵树仍确定
 */
export function generateVelvetGifts(random: () => number = Math.random): VelvetGift[] {
  const S = VELVET_GIFT_SHAPE;
  const INNER_FIRST = VELVET_GIFT_OUTER_COUNT;
  const STACK_FIRST = VELVET_GIFT_OUTER_COUNT + VELVET_GIFT_INNER_COUNT;
  const out: VelvetGift[] = [];
  // 叠盒的抖动在循环里按序消耗，位置和朝向要等洗牌定了 parent 再填
  const stackJitter: number[] = [];
  // 内圈 7 个盒的方位角：叠盒坐在它们上面，朝向以 parent 的方位角为基准
  const innerAzimuth: number[] = [];
  for (let i = 0; i < VELVET_GIFT_COUNT; i++) {
    const inner = i >= INNER_FIRST;
    const stack = i >= STACK_FIRST;
    const r = inner ? S.innerRadius : S.outerRadius;
    // 方位角：外圈 i/16 圈、内圈 / 叠盒 (i−16)%7 / 7 圈再多转 innerPhase（和首尾两个外圈盒错开），整体加 angleOffset
    const turns = inner ? ((i - INNER_FIRST) % VELVET_GIFT_INNER_COUNT) / VELVET_GIFT_INNER_COUNT : i / VELVET_GIFT_OUTER_COUNT;
    const a = turns * TAU + (inner ? S.innerPhase : 0) + S.angleOffset;
    if (inner && !stack) innerAzimuth.push(a);
    let dims: [number, number, number];
    if (stack) dims = [...S.stackDims];
    else if (inner) dims = [...S.innerDims];
    else {
      // 外圈每盒先取宽、再取高（各 1 次），深 = 宽 × 0.84
      const w = lerp(S.outerWidth[0], S.outerWidth[1], random());
      const h = lerp(S.outerHeight[0], S.outerHeight[1], random());
      dims = [w, h, S.depthRatio * w];
    }
    // 朝向 = 径向 ± yawJitter（每盒 1 次）：宽边顺着切向、深边顺着径向，盒子正面朝树外
    const jitter = random() * (2 * S.yawJitter) - S.yawJitter;
    if (stack) {
      stackJitter.push(jitter);
      continue;
    }
    out.push({
      index: i,
      ring: inner ? 'inner' : 'outer',
      position: [Math.sin(a) * r, TREE_BASE_Y, Math.cos(a) * r],
      dims,
      rotationY: a + jitter,
      parent: null,
      paper: PAPER_CYCLE[i % 7],
      ribbon: i % 3 === 1 ? 1 : 0,
      hasBow: true,
    });
  }
  // 洗牌内圈盒的索引，前 5 个依次作叠盒的 parent（6 次 random）
  const order = Array.from({ length: VELVET_GIFT_INNER_COUNT }, (_, k) => INNER_FIRST + k);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let k = 0; k < VELVET_GIFT_STACK_COUNT; k++) {
    const parentIndex = order[k];
    const parent = out[parentIndex];
    // 底盒顶面被盖住，不结蝴蝶结
    parent.hasBow = false;
    const index = STACK_FIRST + k;
    out.push({
      index,
      ring: 'stack',
      // 接近居中 = 正对中心（原型 x/z 完全重合）；y 按盒盖上表面求放置高度，不悬空
      position: [parent.position[0], parent.position[1] + VELVET_GIFT_LID_TOP_RATIO * parent.dims[1], parent.position[2]],
      dims: [...S.stackDims],
      // 和底盒同一朝向基准（parent 的方位角 ± 自己的抖动）：原型 parent 写死 16+k、叠盒方位角按 (i−16)%7 算，两者恰好相等；
      // 这里 parent 按种子洗牌，再按自己的下标算就会坐在底盒上却转去对着另一个方位
      rotationY: innerAzimuth[parentIndex - INNER_FIRST] + stackJitter[k],
      parent: parentIndex,
      paper: PAPER_CYCLE[index % 7],
      ribbon: index % 3 === 1 ? 1 : 0,
      hasBow: true,
    });
  }
  return out;
}

/**
 * XZ 平面的有向包围盒（盒身，不含盒盖 4% 的凸出）。yaw 是绕 y 轴的转角，按 three.js 的约定：
 * 盒身局部 +X 转到 (cos yaw, 0, −sin yaw)、局部 +Z 转到 (sin yaw, 0, cos yaw)，hw 沿局部 X（宽）、hd 沿局部 Z（深）。
 * 和渲染层 euler.set(0, rotationY, 0) 得到的是同一个盒子；平面数学里 y 朝上的转法（局部 X → (cos, +sin)）是它的镜像，不能用
 */
export interface Footprint2D { x: number; z: number; hw: number; hd: number; yaw: number }

export function giftFootprint(gift: VelvetGift): Footprint2D {
  return { x: gift.position[0], z: gift.position[2], hw: gift.dims[0] / 2, hd: gift.dims[2] / 2, yaw: gift.rotationY };
}

/**
 * 两个 2D OBB 是否相交：分离轴定理，只查两条盒各自的 x / z 边方向共 4 条轴（凸四边形在这 4 条轴上都不分离就一定相交）。
 * 只做精确几何，不留余量；相切（投影恰好碰到）按分离处理，不算相交
 */
export function obbIntersects2D(a: Footprint2D, b: Footprint2D): boolean {
  const ca = Math.cos(a.yaw);
  const sa = Math.sin(a.yaw);
  const cb = Math.cos(b.yaw);
  const sb = Math.sin(b.yaw);
  // 盒在单位轴 n 上的投影半径 = hw·|n·局部X| + hd·|n·局部Z|；两盒中心在 n 上的投影距 ≥ 半径之和就分离
  const separatedBy = (nx: number, nz: number): boolean => {
    const ra = a.hw * Math.abs(nx * ca - nz * sa) + a.hd * Math.abs(nx * sa + nz * ca);
    const rb = b.hw * Math.abs(nx * cb - nz * sb) + b.hd * Math.abs(nx * sb + nz * cb);
    const dist = Math.abs((b.x - a.x) * nx + (b.z - a.z) * nz);
    return dist >= ra + rb;
  };
  return !(separatedBy(ca, -sa) || separatedBy(sa, ca) || separatedBy(cb, -sb) || separatedBy(sb, cb));
}
