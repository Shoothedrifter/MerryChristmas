import { Matrix4, Quaternion, Vector3 } from 'three';
import { TIER_COUNT, getTierParams, sampleBranchPoint } from './particleDistribution';

// ─── 礼物盒 ───
// 20 个堆在树底：外圈 10 个中小盒、内圈 6 个大盒、4 个小盒叠在内圈大盒子上。
// 盒子四色（深红 / 墨绿 / 暖白 / 金），丝带用对比色，顶上各有一个蝴蝶结。
export const GIFT_COUNT = 20;
export const GIFT_OUTER_COUNT = 10;
export const GIFT_INNER_COUNT = 6;
export const GIFT_STACKED_COUNT = 4;
export const GIFT_OUTER_LIMIT = 6.5; // 礼物盒外缘（含对角）的半径上限，对应 TREE_BOUNDS.radius
// 树底 y = −7（TREE_HEIGHT 14，轴心在 0），礼物盒底面坐在地面上
const TREE_BASE_Y = -7;

// 外圈：中心半径 5.3–6.0、边长 0.7–1.1；内圈：2.7–3.6、边长 1.0–1.4；叠放：0.55–0.8
const OUTER_RADIUS: readonly [number, number] = [5.3, 6.0];
const OUTER_SIZE: readonly [number, number] = [0.7, 1.1];
const INNER_RADIUS: readonly [number, number] = [2.7, 3.6];
const INNER_SIZE: readonly [number, number] = [1.0, 1.4];
const STACK_SIZE: readonly [number, number] = [0.55, 0.8];

// 盒子形状：多数是立方体，少数是扁的或长的长方体（x / y / z 的比例）
const BOX_SHAPES: ReadonlyArray<readonly [number, number, number]> = [
  [1, 1, 1], [1, 1, 1], [1, 1, 1],
  [1.3, 0.7, 0.9],
  [0.9, 0.65, 1.35],
];

// 盒子颜色和丝带颜色的配对（索引对应）：深红配金、墨绿配红、暖白配红、金配暖白。
// 盒子颜色比参考图提亮一档：树底离 spotlight 远，纯色平面在黑背景里容易糊掉
export const GIFT_BOX_COLORS = ['#A3181C', '#1E7A4A', '#F2E6CC', '#D4AF37'] as const;
export const GIFT_RIBBON_COLORS = ['#FFD700', '#D9342B', '#D9342B', '#FFF8E7'] as const;

export interface Gift {
  position: [number, number, number];
  scale: [number, number, number]; // 未散开时的完整缩放 = 边长 × 形状比例
  rotationY: number;
  colorIndex: number;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const pick = <T>(arr: readonly T[], r: number): T => arr[Math.min(arr.length - 1, Math.floor(r * arr.length))];

export function generateGifts(random: () => number = Math.random): Gift[] {
  const gifts: Gift[] = [];
  // 一圈盒子：角度等分加抖动，大盒往里收，保证含对角的外缘不超过 GIFT_OUTER_LIMIT
  const ring = (count: number, angleOffset: number, jitter: number, radius: readonly [number, number], size: readonly [number, number]) => {
    for (let i = 0; i < count; i++) {
      const angle = (2 * Math.PI * i) / count + angleOffset + (random() - 0.5) * jitter;
      const s = lerp(size[0], size[1], random());
      const shape = pick(BOX_SHAPES, random());
      const halfDiagonal = (s * Math.hypot(shape[0], shape[2])) / 2;
      const rMax = Math.min(radius[1], GIFT_OUTER_LIMIT - halfDiagonal);
      const r = lerp(Math.min(radius[0], rMax), rMax, random());
      gifts.push({
        position: [Math.cos(angle) * r, TREE_BASE_Y + (s * shape[1]) / 2, Math.sin(angle) * r],
        scale: [s * shape[0], s * shape[1], s * shape[2]],
        rotationY: random() * Math.PI,
        colorIndex: Math.floor(random() * GIFT_BOX_COLORS.length),
      });
    }
  };
  // 内圈先放（叠放的盒子要引用它们的索引），角度偏半个格和外圈错开；再放外圈
  ring(GIFT_INNER_COUNT, Math.PI / GIFT_INNER_COUNT / 2, 0.35, INNER_RADIUS, INNER_SIZE);
  ring(GIFT_OUTER_COUNT, 0, 0.4, OUTER_RADIUS, OUTER_SIZE);
  // 叠放：从内圈随机挑几个不重复的大盒子，小盒放在它顶面中心附近，颜色和底盒错开
  const bases: number[] = [];
  while (bases.length < GIFT_STACKED_COUNT) {
    const idx = Math.floor(random() * GIFT_INNER_COUNT);
    if (!bases.includes(idx)) bases.push(idx);
  }
  for (const idx of bases) {
    const base = gifts[idx];
    const s = lerp(STACK_SIZE[0], STACK_SIZE[1], random());
    const a = random() * Math.PI * 2;
    const d = random() * 0.12;
    const color = Math.floor(random() * GIFT_BOX_COLORS.length);
    gifts.push({
      position: [base.position[0] + Math.cos(a) * d, TREE_BASE_Y + base.scale[1] + s / 2, base.position[2] + Math.sin(a) * d],
      scale: [s, s, s],
      rotationY: random() * Math.PI,
      colorIndex: color === base.colorIndex ? (color + 1) % GIFT_BOX_COLORS.length : color,
    });
  }
  return gifts;
}

// ─── 枝上挂件 ───
// 挂件（装饰球 / 蝴蝶结 / 一品红 / 小雪人）的共同采样：按层半径加权抽一条枝
//（层半径越大枝越多越长，才不会全挤在树顶），在枝条外侧 alongMin–alongMax 处取点，
// 再沿水平方向向外推一点让它露出松枝表面。
export const HANGER_OUTWARD_OFFSET = 0.2;

// 按层半径累加的权重表，抽层时用
const TIER_WEIGHTS: number[] = (() => {
  const weights: number[] = [];
  let sum = 0;
  for (let t = 0; t < TIER_COUNT; t++) {
    sum += getTierParams(t).radius;
    weights.push(sum);
  }
  return weights;
})();

export interface BranchSpot {
  position: [number, number, number];
  outward: [number, number, number]; // 该点的水平径向单位向量（朝外），挂件的正面朝这个方向
}

export function sampleBranchSpot(alongMin: number, alongMax: number, random: () => number = Math.random): BranchSpot {
  const roll = random() * TIER_WEIGHTS[TIER_COUNT - 1];
  let tier = TIER_COUNT - 1;
  for (let t = 0; t < TIER_COUNT; t++) {
    if (roll < TIER_WEIGHTS[t]) { tier = t; break; }
  }
  const branchCount = getTierParams(tier).branchCount;
  const branch = Math.min(branchCount - 1, Math.floor(random() * branchCount));
  const p = sampleBranchPoint(tier, branch, lerp(alongMin, alongMax, random()));
  // 沿水平方向向外推；枝轴正好在树干上时随便给个方向
  const horizontalLength = Math.hypot(p[0], p[2]);
  const hx = horizontalLength < 1e-6 ? 1 : p[0] / horizontalLength;
  const hz = horizontalLength < 1e-6 ? 0 : p[2] / horizontalLength;
  return {
    position: [p[0] + hx * HANGER_OUTWARD_OFFSET, p[1], p[2] + hz * HANGER_OUTWARD_OFFSET],
    outward: [hx, 0, hz],
  };
}

// 重采样几次都不满足就接受，避免死循环
const MAX_SPOT_TRIES = 16;

// 在枝条上采样一个离 avoid 里所有点都至少 minDistance 的位置；装饰球和挂件共用
function sampleClearBranchSpot(
  alongMin: number,
  alongMax: number,
  avoid: ReadonlyArray<readonly [number, number, number]>,
  minDistance: number,
  random: () => number,
): BranchSpot {
  let spot = sampleBranchSpot(alongMin, alongMax, random);
  for (let tries = 0; tries < MAX_SPOT_TRIES; tries++) {
    const clear = avoid.every(
      (p) => Math.hypot(p[0] - spot.position[0], p[1] - spot.position[1], p[2] - spot.position[2]) >= minDistance,
    );
    if (clear) break;
    spot = sampleBranchSpot(alongMin, alongMax, random);
  }
  return spot;
}

// ─── 装饰球 ───
// 48 个挂在枝条外侧 75%–95% 的位置。金为主，银 / 红 / 白点缀：金属球（金 / 银）高反光，哑光球（红 / 白）柔和
export const BALL_COUNT = 48;
export const BALL_ALONG_MIN = 0.75;
export const BALL_ALONG_MAX = 0.95;
export const BALL_RADIUS_MIN = 0.16;
export const BALL_RADIUS_MAX = 0.28;
// 球心到挂件中心的最小距离：挂件半宽 + 最大球半径
const BALL_HANGER_CLEARANCE = 0.85;

export type BallFinish = 'metal' | 'matte';
export type BallColor = 'gold' | 'silver' | 'red' | 'white';
const BALL_COLORS: ReadonlyArray<readonly [BallFinish, BallColor]> = [
  ...Array.from({ length: 20 }, () => ['metal', 'gold'] as const),
  ...Array.from({ length: 7 }, () => ['metal', 'silver'] as const),
  ...Array.from({ length: 13 }, () => ['matte', 'red'] as const),
  ...Array.from({ length: 8 }, () => ['matte', 'white'] as const),
];

export interface OrnamentBall {
  position: [number, number, number];
  radius: number;
  finish: BallFinish;
  color: BallColor;
}

function shuffle<T>(arr: T[], random: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// avoid 是要避开的挂件位置：球比挂件小，先放挂件再放球，否则球会正好挡在雪人 / 雪花前面
export function generateOrnamentBalls(
  random: () => number = Math.random,
  avoid: ReadonlyArray<readonly [number, number, number]> = [],
): OrnamentBall[] {
  // 配色表固定比例，打乱后按序分配，保证每次金 / 银 / 红 / 白的数量一致
  const palette = shuffle([...BALL_COLORS], random);
  const balls: OrnamentBall[] = [];
  for (let i = 0; i < BALL_COUNT; i++) {
    const { position } = sampleClearBranchSpot(BALL_ALONG_MIN, BALL_ALONG_MAX, avoid, BALL_HANGER_CLEARANCE, random);
    balls.push({
      position,
      radius: lerp(BALL_RADIUS_MIN, BALL_RADIUS_MAX, random()),
      finish: palette[i][0],
      color: palette[i][1],
    });
  }
  return balls;
}

// ─── 蝴蝶结 / 雪花 / 小雪人 ───
// 挂在枝条更外侧（85%–100%），比球大，露在松枝表面。蝴蝶结和雪花用 GLB 模型（见 components/Ornaments.tsx）。
// facing 是正面法线（枝条的径向 + 向上分量 tilt，归一化），roll 是绕法线的转角
export interface TreeHanger {
  position: [number, number, number];
  size: number;
  facing: [number, number, number];
  roll: number;
}

export const BOW_COUNT = 10;
export const BOW_SIZE: readonly [number, number] = [0.75, 1.0];
export const SNOWFLAKE_COUNT = 12;
export const SNOWFLAKE_SIZE: readonly [number, number] = [0.6, 1.3];
export const SNOWMAN_COUNT = 6;
export const SNOWMAN_SIZE: readonly [number, number] = [0.8, 1.0];

const HANGER_ALONG_MIN = 0.85;
const HANGER_ALONG_MAX = 1.0;

// roll 是绕法线的转角，在 ±rollRange 内随机。蝴蝶结和雪花都有明确的上下（飘带 / 挂环朝上），只小幅度歪一点；
// 雪人没有 roll：它要站直、脸朝外，绕法线转会东倒西歪。
// yawJitter 是水平朝向在枝条径向基础上的随机偏转：薄片挂件（雪花）如果全都严格径向朝外，侧面看只剩一条边
const BOW_ROLL_RANGE = (25 * Math.PI) / 180;
const BOW_YAW_JITTER = (20 * Math.PI) / 180;
const SNOWFLAKE_ROLL_RANGE = (15 * Math.PI) / 180;
const SNOWFLAKE_YAW_JITTER = (55 * Math.PI) / 180;
// 挂件之间（含不同种类）的中心最小距离，约等于最大蝴蝶结的宽度
const HANGER_MIN_DISTANCE = 1.1;

// occupied 是已占用的挂件位置表（输入输出共用）：新挂件离表里任何位置太近就重采样，
// 否则蝴蝶结和雪花会各自随机采样、穿在同一个位置
const generateHangers = (
  count: number,
  size: readonly [number, number],
  tilt: number,
  rollRange: number,
  yawJitter: number,
  occupied: [number, number, number][],
  random: () => number,
): TreeHanger[] => {
  const hangers: TreeHanger[] = [];
  for (let i = 0; i < count; i++) {
    const spot = sampleClearBranchSpot(HANGER_ALONG_MIN, HANGER_ALONG_MAX, occupied, HANGER_MIN_DISTANCE, random);
    occupied.push(spot.position);
    const yaw = (random() - 0.5) * 2 * yawJitter;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const ox = spot.outward[0] * cos - spot.outward[2] * sin;
    const oz = spot.outward[0] * sin + spot.outward[2] * cos;
    const length = Math.hypot(ox, tilt, oz);
    hangers.push({
      position: spot.position,
      size: lerp(size[0], size[1], random()),
      facing: [ox / length, tilt / length, oz / length],
      roll: (random() - 0.5) * 2 * rollRange,
    });
  }
  return hangers;
};

// 蝴蝶结的正面几乎水平、略朝上；雪花竖着挂、略朝外；雪人脸朝水平外侧。
// 树上全部挂件一次生成，三种共用一张占用表互相避让
export function generateTreeHangers(random: () => number = Math.random): { bows: TreeHanger[]; snowflakes: TreeHanger[]; snowmen: TreeHanger[] } {
  const occupied: [number, number, number][] = [];
  return {
    bows: generateHangers(BOW_COUNT, BOW_SIZE, 0.2, BOW_ROLL_RANGE, BOW_YAW_JITTER, occupied, random),
    snowflakes: generateHangers(SNOWFLAKE_COUNT, SNOWFLAKE_SIZE, 0.35, SNOWFLAKE_ROLL_RANGE, SNOWFLAKE_YAW_JITTER, occupied, random),
    snowmen: generateHangers(SNOWMAN_COUNT, SNOWMAN_SIZE, 0, 0, 0, occupied, random),
  };
}

// ─── 挂件朝向 ───
// 把挂件的正面（local +Z）对准 facing、local Y 尽量朝上，再绕法线转 roll，结果写进 out。
// 不能用 setFromUnitVectors：它取的是最短旋转，facing 朝 −z 附近时会把 local Y 转得接近朝下，挂件就倒过来了
const LOOK_ORIGIN = new Vector3();
const WORLD_UP = new Vector3(0, 1, 0);
const Z_AXIS = new Vector3(0, 0, 1);
const lookMatrix = new Matrix4();
const facingVector = new Vector3();
const rollQuaternion = new Quaternion();
export function hangerRotation(facing: readonly [number, number, number], roll: number, out: Quaternion): Quaternion {
  lookMatrix.lookAt(facingVector.fromArray(facing), LOOK_ORIGIN, WORLD_UP);
  out.setFromRotationMatrix(lookMatrix);
  if (roll !== 0) out.multiply(rollQuaternion.setFromAxisAngle(Z_AXIS, roll));
  return out;
}

// ─── 散开 ───
// 散开程度 e 越大装饰物越小：e = 0 原尺寸，e ≥ 1/1.2 缩到 0（消失）；e 为负按 0 处理
export const ORNAMENT_SCATTER_DISTANCE = 6;
export const ORNAMENT_SCALE_FALLOFF = 1.2;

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
