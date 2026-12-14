import { TIER_COUNT, getTierParams, sampleBranchPoint } from './particleDistribution';

// 礼物盒：7 个围在树底，中心落在半径 4.0–5.8 的环上，尺寸越大越往里收，保证含对角的外缘不超过 6.5
export const GIFT_COUNT = 7;
export const GIFT_RADIUS_MIN = 4.0;
export const GIFT_RADIUS_MAX = 5.8;
export const GIFT_SIZE_MIN = 0.8;
export const GIFT_SIZE_MAX = 1.3;
export const GIFT_OUTER_LIMIT = 6.5; // 礼物盒外缘（含对角）的半径上限，对应 TREE_BOUNDS.radius
// 树底 y = −7（TREE_HEIGHT 14，轴心在 0），礼物盒底面坐在地面上
const TREE_BASE_Y = -7;

// 装饰球：24 个挂在枝条外侧 75%–95% 的位置上，再沿水平方向向外推一点，让它露在松枝表面
export const BALL_COUNT = 24;
export const BALL_ALONG_MIN = 0.75;
export const BALL_ALONG_STEP = 0.05;
export const BALL_ALONG_STEPS = 5; // 0.75, 0.8, …, 0.95
export const BALL_RADIUS_MIN = 0.18;
export const BALL_RADIUS_MAX = 0.25;
export const BALL_OUTWARD_OFFSET = 0.2;
const BALL_GOLD_PROBABILITY = 0.7;

// 散开时装饰物沿 normalize(x, 0.2y, z) 外移的距离，以及缩小的速率（e = 1 时缩到 1 − 1.2 < 0，即消失）
export const ORNAMENT_SCATTER_DISTANCE = 6;
export const ORNAMENT_SCALE_FALLOFF = 1.2;

export interface Gift {
  position: [number, number, number];
  size: number;
  rotationY: number;
}

export interface OrnamentBall {
  position: [number, number, number];
  radius: number;
  gold: boolean;
}

export function generateGifts(random: () => number = Math.random): Gift[] {
  const gifts: Gift[] = [];
  for (let i = 0; i < GIFT_COUNT; i++) {
    // 七等分方位角再加 ±0.15 的抖动，避免排成正七边形
    const angle = (2 * Math.PI * i) / GIFT_COUNT + (random() - 0.5) * 0.3;
    const size = GIFT_SIZE_MIN + random() * (GIFT_SIZE_MAX - GIFT_SIZE_MIN);
    // 大礼物往里收：中心半径 + 半个对角线不能超过 GIFT_OUTER_LIMIT
    const rMax = Math.min(GIFT_RADIUS_MAX, GIFT_OUTER_LIMIT - (size / 2) * Math.SQRT2);
    const r = GIFT_RADIUS_MIN + random() * (rMax - GIFT_RADIUS_MIN);
    const rotationY = random() * Math.PI;
    gifts.push({
      position: [Math.cos(angle) * r, TREE_BASE_Y + size / 2, Math.sin(angle) * r],
      size,
      rotationY,
    });
  }
  return gifts;
}

export function generateOrnamentBalls(random: () => number = Math.random): OrnamentBall[] {
  // 层半径越大枝越多、越长，按层半径加权抽层，球才不会全挤在树顶
  const tierWeights: number[] = [];
  let weightSum = 0;
  for (let t = 0; t < TIER_COUNT; t++) {
    weightSum += getTierParams(t).radius;
    tierWeights.push(weightSum);
  }

  const balls: OrnamentBall[] = [];
  for (let i = 0; i < BALL_COUNT; i++) {
    const pick = random() * weightSum;
    let tier = TIER_COUNT - 1;
    for (let t = 0; t < TIER_COUNT; t++) {
      if (pick < tierWeights[t]) { tier = t; break; }
    }
    const branch = Math.min(getTierParams(tier).branchCount - 1, Math.floor(random() * getTierParams(tier).branchCount));
    const step = Math.min(BALL_ALONG_STEPS - 1, Math.floor(random() * BALL_ALONG_STEPS));
    const p = sampleBranchPoint(tier, branch, BALL_ALONG_MIN + step * BALL_ALONG_STEP);

    // 沿水平方向向外推，让球露出枝条表面；枝轴正好在树干上时随便给个方向
    const horizontalLength = Math.hypot(p[0], p[2]);
    const hx = horizontalLength < 1e-6 ? 1 : p[0] / horizontalLength;
    const hz = horizontalLength < 1e-6 ? 0 : p[2] / horizontalLength;

    balls.push({
      position: [p[0] + hx * BALL_OUTWARD_OFFSET, p[1], p[2] + hz * BALL_OUTWARD_OFFSET],
      radius: BALL_RADIUS_MIN + random() * (BALL_RADIUS_MAX - BALL_RADIUS_MIN),
      gold: random() < BALL_GOLD_PROBABILITY,
    });
  }
  return balls;
}

// 散开程度 e 越大装饰物越小：e = 0 原尺寸，e ≥ 1/1.2 缩到 0（消失）；e 为负按 0 处理
export function scatterScale(baseScale: number, expansion: number): number {
  return baseScale * Math.max(0, 1 - Math.max(0, expansion) * ORNAMENT_SCALE_FALLOFF);
}

// 散开时装饰物从原位沿 normalize(x, 0.2y, z) 外移 e × 6；y 分量压到 0.2 倍，让它们主要向四周飞而不是上下飞。
// 正好在轴心上的物体没有水平方向，让它向上飘。结果写进 out 并返回。
export function scatterPosition(
  base: readonly [number, number, number],
  expansion: number,
  out: [number, number, number],
): [number, number, number] {
  const e = Math.max(0, expansion);
  const dy = base[1] * 0.2;
  const length = Math.hypot(base[0], dy, base[2]);
  const dx = length < 1e-6 ? 0 : base[0] / length;
  const uy = length < 1e-6 ? 1 : dy / length;
  const dz = length < 1e-6 ? 0 : base[2] / length;
  const distance = e * ORNAMENT_SCATTER_DISTANCE;
  out[0] = base[0] + dx * distance;
  out[1] = base[1] + uy * distance;
  out[2] = base[2] + dz * distance;
  return out;
}
