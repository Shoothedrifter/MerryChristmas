import { Matrix4, Quaternion, Vector3 } from 'three';
import { TIER_COUNT, getTierParams, sampleBranchPoint } from './particleDistribution';
import {
  DELAY_SPREAD,
  EXPLODE_MAX,
  EXPLODE_MIN,
  NOISE_BASE,
  NOISE_FLOW,
  NOISE_GAIN,
  NOISE_SCALE,
  SWIRL_PER_UNIT_Y,
} from './particleConstants';
import { snoise } from './noise';

// ─── 礼物盒 ───
// 28 个堆在树底：外圈 16 个中小盒、内圈 7 个大盒、5 个小盒歪着叠在内圈大盒子上。
// 三种 GLB 模型（见 components/Ornaments.tsx）：星星方盒 / 高盒 / 扁盒，丝带和点缀在模型里，包装纸按 GIFT_VARIANTS 换色。
export const GIFT_COUNT = 28;
export const GIFT_OUTER_COUNT = 16;
export const GIFT_INNER_COUNT = 7;
export const GIFT_STACKED_COUNT = 5;
export const GIFT_OUTER_LIMIT = 6.5; // 礼物盒外缘（含对角）的半径上限，对应 TREE_BOUNDS.radius
// 树底 y = −7（TREE_HEIGHT 14，轴心在 0），礼物盒底面坐在地面上；散开的穿地检查也以它为地面
export const TREE_BASE_Y = -7;
// 礼物散开时方向的 y 分量（scatterPose 的 up）：礼物在树底，沿默认的 0.2y 只会往外飞，给一个固定的向上分量让它们散开时往上抬一点
export const GIFT_SCATTER_UP = 1.5;

// 三种模型的盒体尺寸（x / y / z，不含蝴蝶结），GLB 原点在盒底中心
export const GIFT_MODEL_BOX: ReadonlyArray<readonly [number, number, number]> = [
  [0.88, 0.72, 0.83], // burgundy_stars：方盒
  [0.58, 0.85, 0.58], // champagne_tall：高盒
  [1.12, 0.38, 0.72], // ruby_wide：扁盒
];
export type GiftModel = 0 | 1 | 2;

// 包装纸颜色变体：hex = null 用模型原色（酒红 / 香槟 / 红宝石），否则替换包装纸的 color，丝带和点缀不动；
// key 是色系，叠放的小盒按它和底盒错开（酒红 / 红宝石同属 red，金黄 / 香槟同属 gold，只看 hex 会漏掉这两种撞色）
// 暖白 #F2E6CC 和墨绿 / 金黄都沿用最早程序化盒子的色值；高盒是酒红丝带，暖白配红正好是旧版的搭配
export interface GiftPaper {
  key: 'red' | 'green' | 'gold' | 'ivory';
  hex: string | null;
}
export const GIFT_VARIANTS: ReadonlyArray<readonly GiftPaper[]> = [
  [
    { key: 'red', hex: null }, // 酒红
    { key: 'green', hex: '#1E7A4A' }, // 墨绿
    { key: 'gold', hex: '#D4AF37' }, // 金黄
    { key: 'ivory', hex: '#F2E6CC' }, // 暖白
  ], // 方盒，金丝带 + 烫金星
  [{ key: 'gold', hex: null }, { key: 'green', hex: '#1E7A4A' }, { key: 'ivory', hex: '#F2E6CC' }], // 高盒：香槟 / 墨绿 / 暖白，酒红丝带
  [{ key: 'red', hex: null }, { key: 'green', hex: '#1E7A4A' }, { key: 'ivory', hex: '#F2E6CC' }], // 扁盒：红宝石 / 墨绿 / 暖白，金丝带
];

// 外圈：中心半径 5.3–6.0、缩放 0.95–1.45；内圈：2.7–3.6、缩放 1.3–1.85；叠放：0.7–1.0
//（方盒宽 0.88，内圈缩放 1.3–1.85 时宽度是 1.15–1.6，比最早程序化立方体的 1.0–1.4 再大一圈）
const OUTER_RADIUS: readonly [number, number] = [5.3, 6.0];
const OUTER_SIZE: readonly [number, number] = [0.95, 1.45];
const INNER_RADIUS: readonly [number, number] = [2.7, 3.6];
const INNER_SIZE: readonly [number, number] = [1.3, 1.85];
const STACK_SIZE: readonly [number, number] = [0.7, 1.0];
// 每圈各（模型, 变体）的配额，打乱后按序分配：两圈合计红 7 / 绿 6 / 黄 5 / 暖白 5，三种暖白都出现
type GiftKey = readonly [model: GiftModel, variant: number];
const INNER_QUOTA: readonly GiftKey[] = [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2], [2, 0], [2, 1]];
const OUTER_QUOTA: readonly GiftKey[] = [[0, 0], [0, 0], [0, 1], [0, 2], [0, 3], [0, 3], [1, 0], [1, 0], [1, 1], [1, 1], [1, 2], [2, 0], [2, 0], [2, 0], [2, 1], [2, 2]];
// 叠放的小盒用方盒或高盒（扁盒太矮，叠上去看不出是盒子），颜色和底盒错开
const STACK_MODELS: readonly GiftModel[] = [0, 1];
// 叠放盒中心到底盒中心的距离 = 底盒在该方向半宽 × 这个比例，让小盒歪到底盒一侧、蝴蝶结露出另一侧
const STACK_OFFSET_RATIO = 0.6;

export interface Gift {
  position: [number, number, number]; // 盒体中心
  scale: [number, number, number]; // 盒体尺寸（已含模型比例和统一缩放）
  rotationY: number;
  model: GiftModel;
  variant: number; // 包装纸变体在 GIFT_VARIANTS[model] 里的索引
}

// 低档不会加载 GLB，原色取自三款模型的包装纸与丝带材质。
const SIMPLE_GIFT_COLORS = [
  ['#8c132a', '#e0bd75'],
  ['#c29e5d', '#9b2037'],
  ['#b22036', '#e0bd75'],
] as const;

export function getSimpleGiftColors({ model, variant }: Pick<Gift, 'model' | 'variant'>): readonly [paper: string, ribbon: string] {
  const [paper, ribbon] = SIMPLE_GIFT_COLORS[model];
  return [GIFT_VARIANTS[model][variant].hex ?? paper, ribbon];
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function shuffle<T>(arr: T[], random: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function generateGifts(random: () => number = Math.random): Gift[] {
  const gifts: Gift[] = [];
  // 一圈盒子：角度等分加抖动，大盒往里收，保证含对角的外缘不超过 GIFT_OUTER_LIMIT
  const ring = (count: number, angleOffset: number, jitter: number, radius: readonly [number, number], size: readonly [number, number], quota: readonly GiftKey[]) => {
    const keys = shuffle([...quota], random);
    for (let i = 0; i < count; i++) {
      const [model, variant] = keys[i];
      const angle = (2 * Math.PI * i) / count + angleOffset + (random() - 0.5) * jitter;
      const s = lerp(size[0], size[1], random());
      const box = GIFT_MODEL_BOX[model];
      const halfDiagonal = (s * Math.hypot(box[0], box[2])) / 2;
      const rMax = Math.min(radius[1], GIFT_OUTER_LIMIT - halfDiagonal);
      const r = lerp(Math.min(radius[0], rMax), rMax, random());
      gifts.push({
        position: [Math.cos(angle) * r, TREE_BASE_Y + (s * box[1]) / 2, Math.sin(angle) * r],
        scale: [s * box[0], s * box[1], s * box[2]],
        rotationY: random() * Math.PI,
        model,
        variant,
      });
    }
  };
  // 内圈先放（叠放的盒子要引用它们的索引），角度偏半个格和外圈错开；再放外圈
  ring(GIFT_INNER_COUNT, Math.PI / GIFT_INNER_COUNT / 2, 0.35, INNER_RADIUS, INNER_SIZE, INNER_QUOTA);
  ring(GIFT_OUTER_COUNT, 0, 0.4, OUTER_RADIUS, OUTER_SIZE, OUTER_QUOTA);
  // 叠放：从内圈随机挑几个不重复的大盒子，小盒歪到底盒顶面的一侧（沿底盒自己的 x 或 z 轴偏出去）
  const bases: number[] = [];
  while (bases.length < GIFT_STACKED_COUNT) {
    const idx = Math.floor(random() * GIFT_INNER_COUNT);
    if (!bases.includes(idx)) bases.push(idx);
  }
  const stackModels = shuffle(
    Array.from({ length: GIFT_STACKED_COUNT }, (_, i) => STACK_MODELS[i % STACK_MODELS.length]),
    random,
  );
  for (let k = 0; k < bases.length; k++) {
    const base = gifts[bases[k]];
    const s = lerp(STACK_SIZE[0], STACK_SIZE[1], random());
    const box = GIFT_MODEL_BOX[stackModels[k]];
    const rotationY = base.rotationY + (random() - 0.5) * 0.7;
    // 颜色和底盒错开：在色系和底盒不同的变体里随机挑一个（叠放模型是方盒 / 高盒，去掉一个色系至少还剩两个）
    const baseKey = GIFT_VARIANTS[base.model][base.variant].key;
    const candidates = GIFT_VARIANTS[stackModels[k]].flatMap((paper, v) => (paper.key === baseKey ? [] : [v]));
    const variant = candidates[Math.floor(random() * candidates.length)];
    // 沿底盒的 x 或 z 轴偏，再按底盒朝向转到世界坐标（绕 y 轴：x' = x cos + z sin，z' = −x sin + z cos）
    const local = random() < 0.5 ? [base.scale[0] * STACK_OFFSET_RATIO * 0.5, 0] : [0, base.scale[2] * STACK_OFFSET_RATIO * 0.5];
    const cos = Math.cos(base.rotationY);
    const sin = Math.sin(base.rotationY);
    const dx = local[0] * cos + local[1] * sin;
    const dz = -local[0] * sin + local[1] * cos;
    gifts.push({
      position: [base.position[0] + dx, TREE_BASE_Y + base.scale[1] + (s * box[1]) / 2, base.position[2] + dz],
      scale: [s * box[0], s * box[1], s * box[2]],
      rotationY,
      model: stackModels[k],
      variant,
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

// ─── 散开：装饰物跟着粒子云一起散 ───
// 三个运动和 shaders/treePoints.ts 顶点着色器里的粒子完全一致：
// ① 沿 normalize(x, 0.2y, z) 飞 EXPLODE_MIN–EXPLODE_MAX，每件按原位置的哈希延迟错开起跑；
// ② 在同一个 simplex 噪声场里漂（按原位置采样，装饰和旁边的粒子一起飘）；
// ③ 绕树轴螺旋，越高转越多。不缩小。
// 和粒子不同的一点：树底下方的装饰不往下飞，否则会穿过地面（粒子穿到地面下面看不见，装饰是实体的）
// 0–1 的哈希，由原位置得到；粒子用两个独立随机数，这里距离和延迟也用两个不同偏移
export const hash01 = (x: number, y: number, z: number): number => {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s);
};

export interface ScatterOptions {
  up?: number; // 替换方向的 y 分量（默认 0.2y，但不取负）。礼物在树底，要往上抬一点
  drift?: number; // 静止时的噪声幅度，默认 NOISE_BASE（和粒子一样一直在飘）；传 0 则静止时不动（礼物放在地上，不漂）
}

export interface ScatterPose {
  yaw: number; // 绕树轴的螺旋角（弧度），调用方乘在自身旋转外面
}

// 把 base（树局部坐标）按展开程度 expansion、时刻 time 散开，位置写进 out
export function scatterPose(
  base: readonly [number, number, number],
  expansion: number,
  time: number,
  out: [number, number, number],
  options: ScatterOptions = {},
): ScatterPose {
  const delay = hash01(base[0] + 13.1, base[1] + 7.7, base[2] + 3.3) * DELAY_SPREAD;
  const e = Math.min(1, Math.max(0, (Math.max(0, expansion) - delay) / (1 - DELAY_SPREAD)));
  const es = e * e * (3 - 2 * e);
  // ① 飞散
  const dist = EXPLODE_MIN + hash01(base[0], base[1], base[2]) * (EXPLODE_MAX - EXPLODE_MIN);
  let dx = base[0];
  // 树底下方的装饰不往下飞：粒子穿到地面下面看不见，装饰是实体的，会看到半个球嵌在地面里（地面在树局部 y = -7）
  let dy = Math.max(options.up ?? 0.2 * base[1], 0);
  let dz = base[2];
  if (Math.hypot(dx, dz) < 1e-6) {
    const angle = 2 * Math.PI * hash01(base[1], base[2], base[0]);
    dx = Math.cos(angle);
    dy = 0;
    dz = Math.sin(angle);
  }
  const len = Math.hypot(dx, dy, dz);
  const px = base[0] + (dx / len) * dist * es;
  let py = base[1] + (dy / len) * dist * es;
  const pz = base[2] + (dz / len) * dist * es;
  // ② 噪声漂移（幅度随散开程度放大）
  const nx = base[0] * NOISE_SCALE;
  const ny = base[1] * NOISE_SCALE + time * NOISE_FLOW;
  const nz = base[2] * NOISE_SCALE;
  const amp = (options.drift ?? NOISE_BASE) + es * NOISE_GAIN;
  const qx = px + snoise(nx, ny, nz) * amp;
  py += snoise(nx + 31.7, ny + 31.7, nz + 31.7) * amp;
  const qz = pz + snoise(nx + 74.3, ny + 74.3, nz + 74.3) * amp;
  // ③ 螺旋
  const yaw = es * 2 * Math.PI * base[1] * SWIRL_PER_UNIT_Y;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out[0] = qx * c - qz * s;
  out[1] = py;
  out[2] = qx * s + qz * c;
  return { yaw };
}
