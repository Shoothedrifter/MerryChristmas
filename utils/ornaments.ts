import { Matrix4, Quaternion, Vector3 } from 'three';
import { TIER_COUNT, getTierParams, sampleBranchPoint } from './particleDistribution';
import { remapTreePoint, type TreeShape } from './treeShape';
import {
  buildBallFlight, flightNoiseLimit, hasFlightClearance, reserveBallFlight, scatterProgress, scatterYaw, type BallFlight,
} from './ballFlight';
import {
  DELAY_SPREAD,
  EXPLODE_MAX,
  EXPLODE_MIN,
  NOISE_BASE,
  NOISE_FLOW,
  NOISE_GAIN,
  NOISE_SCALE,
} from './particleConstants';
import { snoise } from './noise';
import { CLASSIC, type BallFinish, type BallSpec, type HangerStyle, type OrnamentStyle } from './treeStyles';

// 这两个类型的定义跟着风格注册表走（treeStyles.ts）；这里 re-export 是为了旧引用不用改
export type { BallFinish, GiftPaper } from './treeStyles';

// ─── 礼物盒 ───
// 28 个堆在树底：外圈 16 个中小盒、内圈 7 个大盒、5 个小盒歪着叠在内圈大盒子上。
// 三种 GLB 模型（见 components/Ornaments.tsx）：星星方盒 / 高盒 / 扁盒，丝带和点缀在模型里，包装纸按风格的 gifts 表（treeStyles.ts）换色。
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
  variant: number; // 包装纸变体在风格 gifts[model] 里的索引
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function shuffle<T>(arr: T[], random: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function generateGifts(random: () => number = Math.random, gifts: OrnamentStyle['gifts'] = CLASSIC.ornaments.gifts): Gift[] {
  const out: Gift[] = [];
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
      out.push({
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
    const base = out[bases[k]];
    const s = lerp(STACK_SIZE[0], STACK_SIZE[1], random());
    const box = GIFT_MODEL_BOX[stackModels[k]];
    const rotationY = base.rotationY + (random() - 0.5) * 0.7;
    // 颜色和底盒错开：在色系和底盒不同的变体里随机挑一个（叠放模型是方盒 / 高盒，去掉一个色系至少还剩两个）
    const baseKey = gifts[base.model][base.variant].key;
    const candidates = gifts[stackModels[k]].flatMap((paper, v) => (paper.key === baseKey ? [] : [v]));
    const variant = candidates[Math.floor(random() * candidates.length)];
    // 沿底盒的 x 或 z 轴偏，再按底盒朝向转到世界坐标（绕 y 轴：x' = x cos + z sin，z' = −x sin + z cos）
    const local = random() < 0.5 ? [base.scale[0] * STACK_OFFSET_RATIO * 0.5, 0] : [0, base.scale[2] * STACK_OFFSET_RATIO * 0.5];
    const cos = Math.cos(base.rotationY);
    const sin = Math.sin(base.rotationY);
    const dx = local[0] * cos + local[1] * sin;
    const dz = -local[0] * sin + local[1] * cos;
    out.push({
      position: [base.position[0] + dx, TREE_BASE_Y + base.scale[1] + (s * box[1]) / 2, base.position[2] + dz],
      scale: [s * box[0], s * box[1], s * box[2]],
      rotationY,
      model: stackModels[k],
      variant,
    });
  }
  return out;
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

// 在枝条上采样一个点。shape 是树形 remap（风格填了才做）：挂件 / 球 / 粒子 / 相框都按同一棵树摆；采样本身不消耗额外的 random
export function sampleBranchSpot(alongMin: number, alongMax: number, random: () => number = Math.random, shape?: TreeShape): BranchSpot {
  const roll = random() * TIER_WEIGHTS[TIER_COUNT - 1];
  let tier = TIER_COUNT - 1;
  for (let t = 0; t < TIER_COUNT; t++) {
    if (roll < TIER_WEIGHTS[t]) { tier = t; break; }
  }
  const branchCount = getTierParams(tier).branchCount;
  const branch = Math.min(branchCount - 1, Math.floor(random() * branchCount));
  return branchSpotAt(tier, branch, lerp(alongMin, alongMax, random()), shape);
}

function branchSpotAt(tier: number, branch: number, along: number, shape?: TreeShape): BranchSpot {
  const p = remapTreePoint(sampleBranchPoint(tier, branch, along), shape);
  // 沿水平方向向外推；枝轴正好在树干上时随便给个方向（水平缩放不改径向方向，outward 不受 shape 影响）
  const horizontalLength = Math.hypot(p[0], p[2]);
  const hx = horizontalLength < 1e-6 ? 1 : p[0] / horizontalLength;
  const hz = horizontalLength < 1e-6 ? 0 : p[2] / horizontalLength;
  return {
    position: [p[0] + hx * HANGER_OUTWARD_OFFSET, p[1], p[2] + hz * HANGER_OUTWARD_OFFSET],
    outward: [hx, 0, hz],
  };
}

// ─── 构图锚点 ───
// 锚点直接就是树局部坐标（风格表里写死），不再从 [u, 方位角] 反推：反推要先把原型坐标换算成"到树冠顶的比例"、再按层半径公式算回去，
// 两次近似叠加后 y 偏了半个单位，树冠底那只大结就悬在了枝梢外（阶段 B 目检）。Pink Velvet 的六个值 = 原型 layout.json 的 center
//（html 单位）经 local() = [11x, −7 + 11(y + .685), 11z]，和原型的粒子在同一空间——也就是阶段 C 树形 remap 之后的空间
// 把锚点 [x, y, z] 原样当作 BranchSpot 的位置；outward 取水平径向（挂件正面朝树外），在树轴上时退回 +Z。不消耗 random
export function anchorSpot(anchor: readonly [number, number, number]): BranchSpot {
  const [x, y, z] = anchor;
  const horizontal = Math.hypot(x, z);
  const outward: [number, number, number] = horizontal > 1e-9 ? [x / horizontal, 0, z / horizontal] : [0, 0, 1];
  return {
    position: [x, y, z],
    outward,
  };
}

// 锚点挂件摆好后，在它正面（沿最终 facing 的水平分量）前方这么远处再登记一个占用点。
// 中心距避让挡不住"正前方"：球离大结中心 ≥ ballClearance 就算合格，却可以正好飘在主结和相机之间把它挡住；
// 大结半宽约 0.5–0.6，再往前 0.6 的点也要球让开，正面这一块才空出来。只给有 anchors 的挂件登记，默认路径不碰
export const HANGER_ANCHOR_GUARD = 0.6;

// 重采样几次都不满足就接受，避免死循环
const MAX_SPOT_TRIES = 16;

// 在枝条上采样一个离 avoid 里所有点都至少 minDistance 的位置；装饰球和挂件共用
function sampleClearBranchSpot(
  alongMin: number,
  alongMax: number,
  avoid: ReadonlyArray<readonly [number, number, number]>,
  minDistance: number,
  random: () => number,
  shape?: TreeShape,
): BranchSpot {
  let spot = sampleBranchSpot(alongMin, alongMax, random, shape);
  for (let tries = 0; tries < MAX_SPOT_TRIES; tries++) {
    const clear = avoid.every(
      (p) => Math.hypot(p[0] - spot.position[0], p[1] - spot.position[1], p[2] - spot.position[2]) >= minDistance,
    );
    if (clear) break;
    spot = sampleBranchSpot(alongMin, alongMax, random, shape);
  }
  return spot;
}

// ─── 装饰球 ───
// 挂在枝条外侧 75%–95% 的位置；数量、配色和尺寸来自风格的配额表（classic：48 个，金为主，银 / 红 / 暖白点缀；金属球高反光，哑光球柔和）
export const BALL_ALONG_MIN = 0.75;
export const BALL_ALONG_MAX = 0.95;
// 挂件的半宽；球心到挂件中心的最小距离 = 这个 + 该风格的最大球半径（见 ballClearance）
export const HANGER_HALF_WIDTH = 0.57;

export interface OrnamentBall {
  position: [number, number, number];
  radius: number;
  finish: BallFinish;
  /** sRGB 十六进制，渲染层 new THREE.Color(hex) */
  hex: string;
  /** 仅需要约束飞散轨迹的球有这份初始化结果。 */
  scatter?: ScatterOptions;
}

// 球心到挂件中心的最小距离：挂件半宽 + 该风格里最大的球半径（各项 size[1] 的最大值，没填 size 的用 ballRadius[1]）。
// 按最大球算而不是按每个球各自的半径算：clearance 一旦因球而异，sampleClearBranchSpot 的重采样次数就变，random 的消耗跟着变、布局会漂。
// classic 算出来 0.57 + 0.28 = 0.85，和原来的常量一字不差
export function ballClearance(balls: ReadonlyArray<BallSpec>, ballRadius: readonly [number, number]): number {
  return HANGER_HALF_WIDTH + Math.max(...balls.map((b) => b.size?.[1] ?? ballRadius[1]));
}

// avoid 是要避开的挂件位置：球比挂件小，先放挂件再放球，否则球会正好挡在雪人 / 雪花前面
export function generateOrnamentBalls(
  random: () => number = Math.random,
  avoid: ReadonlyArray<readonly [number, number, number]> = [],
  balls: ReadonlyArray<BallSpec> = CLASSIC.ornaments.balls,
  ballCount: number = CLASSIC.ornaments.ballCount,
  ballRadius: readonly [number, number] = CLASSIC.ornaments.ballRadius,
  options: BallCollisionOptions = {},
): OrnamentBall[] {
  // 配额表固定比例，展开后打乱再按序分配，保证每次各色的数量一致
  const palette = shuffle(balls.flatMap((b) => Array.from({ length: b.count }, () => b)), random);
  const clearance = ballClearance(balls, ballRadius);
  if (options.avoidBalls) return placeBallsAvoidingBalls(palette, ballCount, ballRadius, avoid, clearance, options, random);
  const out: OrnamentBall[] = [];
  for (let i = 0; i < ballCount; i++) {
    const spec = palette[i];
    const { position } = sampleClearBranchSpot(BALL_ALONG_MIN, BALL_ALONG_MAX, avoid, clearance, random, options.shape);
    out.push({
      position,
      // 每球仍然只消耗一次 random 取半径：随机序列和改前一致
      radius: lerp(spec.size?.[0] ?? ballRadius[0], spec.size?.[1] ?? ballRadius[1], random()),
      finish: spec.finish,
      hex: spec.hex,
    });
  }
  return out;
}

// ─── 球互相避让：先抽半径，再在同一张占用表上找空位 ───
export interface BallCollisionOptions {
  /** 开启互相避让；不填 / false 走默认路径，代码路径、消耗、返回值一字不改 */
  avoidBalls?: boolean;
  /** 位置候选最多重采样几次（不含第一个候选）；不填 = BALL_SPOT_TRIES */
  tries?: number;
  /** Pink Velvet 需要重现原来的最小冲突候选。 */
  fallback?: OrnamentStyle['ballFallback'];
  /** 为球的漂移预留净空，并检查整个散开和复原过程。 */
  drift?: number;
  /** 树形 remap（风格的 shape）；不填 = 默认形状。两条路径都认它，默认路径不传就是 undefined */
  shape?: TreeShape;
}
// 两球之间除 r1 + r2 之外再留的呼吸余量：球贴着球看着像粘成一团，留一点缝
export const BALL_BREATHING = 0.08;
// Pink Velvet 的历史重采样次数。
export const BALL_SPOT_TRIES = 64;

function findFreeBallSpot(isFree: (position: BranchSpot['position']) => boolean, shape?: TreeShape): BranchSpot {
  // 仍在原有枝条外侧 75%–95% 取点。先扫所有枝的中心，再向两侧细分，无需再推进随机流。
  for (const fraction of [0.5, 0, 1, 0.25, 0.75, 0.125, 0.375, 0.625, 0.875]) {
    const along = lerp(BALL_ALONG_MIN, BALL_ALONG_MAX, fraction);
    for (let tier = 0; tier < TIER_COUNT; tier++) {
      const { branchCount } = getTierParams(tier);
      for (let branch = 0; branch < branchCount; branch++) {
        const spot = branchSpotAt(tier, branch, along, shape);
        if (isFree(spot.position)) return spot;
      }
    }
  }
  throw new RangeError('当前枝位无法容纳指定数量和尺寸的装饰球');
}

function placeBallsAvoidingBalls(
  palette: readonly BallSpec[],
  ballCount: number,
  ballRadius: readonly [number, number],
  avoid: ReadonlyArray<readonly [number, number, number]>,
  clearance: number,
  options: BallCollisionOptions,
  random: () => number,
): OrnamentBall[] {
  const { tries = BALL_SPOT_TRIES, shape, fallback, drift } = options;
  const out: OrnamentBall[] = [];
  const flights: BallFlight[] = [];
  const travel: [number, number, number] = [0, 0, 0];
  // 候选的冲突量 = 所有障碍里"要求距离 − 实际距离"的最大值：≤ 0 就是干净的，> 0 就是没让开（越大越糟）
  const conflictOf = (position: readonly [number, number, number], radius: number, placed: readonly OrnamentBall[]): number => {
    let worst = 0;
    for (const p of avoid) worst = Math.max(worst, clearance - Math.hypot(p[0] - position[0], p[1] - position[1], p[2] - position[2]));
    for (const b of placed) worst = Math.max(worst, b.radius + radius + BALL_BREATHING - Math.hypot(b.position[0] - position[0], b.position[1] - position[1], b.position[2] - position[2]));
    return worst;
  };
  for (let i = 0; i < ballCount; i++) {
    const spec = palette[i];
    // 先抽半径：避让距离要知道这个球多大。每球仍然只消耗一次 random 取半径
    const radius = lerp(spec.size?.[0] ?? ballRadius[0], spec.size?.[1] ?? ballRadius[1], random());
    let flight: BallFlight | undefined;
    const candidateConflict = (position: BranchSpot['position']): number => {
      const conflict = conflictOf(position, radius, out);
      if (conflict > 0 || drift === undefined) return conflict;
      const [x, y, z] = position;
      scatterTravel(x, y, z, undefined, travel);
      const candidate = buildBallFlight(position, travel, scatterDelay(x, y, z), radius);
      if (!hasFlightClearance(candidate, flights, drift)) return Infinity;
      flight = candidate;
      return 0;
    };
    // 首个合格候选直接使用。保留冲突最小的候选，供需要复现旧布局的风格使用。
    let best = sampleBranchSpot(BALL_ALONG_MIN, BALL_ALONG_MAX, random, shape);
    let bestConflict = candidateConflict(best.position);
    for (let resamples = 0; bestConflict > 0 && resamples < tries; resamples++) {
      const candidate = sampleBranchSpot(BALL_ALONG_MIN, BALL_ALONG_MAX, random, shape);
      const conflict = candidateConflict(candidate.position);
      if (conflict < bestConflict) {
        best = candidate;
        bestConflict = conflict;
      }
    }
    if (bestConflict > 0 && (fallback !== 'leastConflict' || drift !== undefined)) {
      best = findFreeBallSpot((position) => candidateConflict(position) === 0, shape);
    }
    // 放入即登记：后面的球把它当障碍
    const ball: OrnamentBall = { position: best.position, radius, finish: spec.finish, hex: spec.hex };
    if (flight) {
      reserveBallFlight(flight, flights);
      ball.scatter = { drift, noiseLimits: flight.noiseLimits };
    }
    out.push(ball);
  }
  return out;
}

// 按 finish 分成三组给渲染层：每种 finish 一个 instancedMesh + 一种材质。组内顺序 = 生成顺序，不消耗随机数。
// 不论该 finish 有没有球都返回键，渲染层按固定顺序遍历 BALL_FINISHES，表里少了某项也稳
export function groupBallsByFinish(balls: readonly OrnamentBall[]): Record<BallFinish, OrnamentBall[]> {
  const out: Record<BallFinish, OrnamentBall[]> = { metal: [], matte: [], gloss: [] };
  for (const b of balls) out[b.finish].push(b);
  return out;
}

// ─── 蝴蝶结 / 雪花 / 小雪人 ───
// 挂在枝条更外侧（85%–100%），比球大，露在松枝表面。蝴蝶结和雪花用 GLB 模型（见 components/Ornaments.tsx）。
// facing 是正面法线（枝条的径向 + 向上分量 tilt，归一化），roll 是绕法线的转角，lean 是绕 local X 的俯仰角（见 hangerRotation）
export interface TreeHanger {
  position: [number, number, number];
  size: number;
  facing: [number, number, number];
  roll: number;
  lean: number;
}

const HANGER_ALONG_MIN = 0.85;
const HANGER_ALONG_MAX = 1.0;
// 挂件之间（含不同种类）的中心最小距离，约等于最大蝴蝶结的宽度
const HANGER_MIN_DISTANCE = 1.1;

// occupied 是已占用的挂件位置表（输入输出共用）：新挂件离表里任何位置太近就重采样，
// 否则各类挂件会各自随机采样、穿在同一个位置。数量 / 尺寸 / 朝向的参数（count / size / tilt / rollRange / yawJitter / leanRange / lift）都在 spec 里
const generateHangers = (spec: HangerStyle, occupied: [number, number, number][], random: () => number, shape?: TreeShape): TreeHanger[] => {
  const { count, size, tilt, rollRange, yawJitter, leanRange = 0, lift = 0, anchors } = spec;
  const hangers: TreeHanger[] = [];
  // 抬高后的位置才是挂件的真实位置：采样点要离占用表 ≥ 最小距离 + 最大抬升量，抬完才不会贴到邻居身上。
  // lift = 0 时加的就是 0，classic 的采样距离和随机数消耗都和原来一字不差
  const clearance = HANGER_MIN_DISTANCE + lift * size[1];
  for (let i = 0; i < count; i++) {
    // 钉在锚点上的挂件位置是定死的：不采样、不消耗位置随机数，也不查占用表（构图优先）；锚点本身就是 remap 后空间的坐标，不再过 shape
    // 后面 yaw / size / roll / lean 的消耗顺序和随机挂件完全一样，没有 anchors 时这一行就是原来的采样
    const anchored = anchors !== undefined && i < anchors.length;
    const spot = anchored ? anchorSpot(anchors[i]) : sampleClearBranchSpot(HANGER_ALONG_MIN, HANGER_ALONG_MAX, occupied, clearance, random, shape);
    const yaw = (random() - 0.5) * 2 * yawJitter;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const ox = spot.outward[0] * cos - spot.outward[2] * sin;
    const oz = spot.outward[0] * sin + spot.outward[2] * cos;
    const length = Math.hypot(ox, tilt, oz);
    const hangerSize = lerp(size[0], size[1], random());
    const roll = (random() - 0.5) * 2 * rollRange;
    // lean 的随机数只在 leanRange > 0 时消耗：classic 不填这项，消耗顺序不变，后面挂件的采样点才不变
    const lean = leanRange > 0 ? (random() - 0.5) * 2 * leanRange : 0;
    const position: [number, number, number] = [spot.position[0], spot.position[1] + lift * hangerSize, spot.position[2]];
    occupied.push(position);
    if (anchored) {
      // 正面再登记一个 guard 点（见 HANGER_ANCHOR_GUARD）：沿 facing 的水平分量归一化往前推，后面的挂件和球都要让开它
      const horizontal = Math.hypot(ox, oz);
      occupied.push([
        position[0] + (ox / horizontal) * HANGER_ANCHOR_GUARD,
        position[1],
        position[2] + (oz / horizontal) * HANGER_ANCHOR_GUARD,
      ]);
    }
    hangers.push({ position, size: hangerSize, facing: [ox / length, tilt / length, oz / length], roll, lean });
  }
  return hangers;
};

// 树上全部挂件一次生成：按 hangers 表的顺序逐类摆放（先摆的先占位），全部共用一张占用表互相避让。
// 返回二维数组，第 i 项是 hangers[i] 那一类的挂件；classic 的 tilt / roll / yawJitter 含义见 treeStyles.ts 的 HangerStyle。
// occupied（输入输出共用）可以传进一张已有表，摆完后读到全部占用点——含锚点挂件的 guard；不传时每次新建一张空表，行为和原来一样。
// shape 是树形 remap（风格的 shape）：随机挂件的采样点按它映射；不传 = 默认形状
export function generateTreeHangers(
  random: () => number = Math.random,
  hangers: readonly HangerStyle[] = CLASSIC.ornaments.hangers,
  occupied: [number, number, number][] = [],
  shape?: TreeShape,
): TreeHanger[][] {
  return hangers.map((spec) => generateHangers(spec, occupied, random, shape));
}

// ─── 挂件朝向 ───
// 把挂件的正面（local +Z）对准 facing、local Y 尽量朝上，再绕法线转 roll，最后绕 local X 俯仰 lean，结果写进 out。
// 不能用 setFromUnitVectors：它取的是最短旋转，facing 朝 −z 附近时会把 local Y 转得接近朝下，挂件就倒过来了
const LOOK_ORIGIN = new Vector3();
const WORLD_UP = new Vector3(0, 1, 0);
const Z_AXIS = new Vector3(0, 0, 1);
const X_AXIS = new Vector3(1, 0, 0);
const lookMatrix = new Matrix4();
const facingVector = new Vector3();
const rollQuaternion = new Quaternion();
const leanQuaternion = new Quaternion();
export function hangerRotation(facing: readonly [number, number, number], roll: number, lean: number, out: Quaternion): Quaternion {
  lookMatrix.lookAt(facingVector.fromArray(facing), LOOK_ORIGIN, WORLD_UP);
  out.setFromRotationMatrix(lookMatrix);
  if (roll !== 0) out.multiply(rollQuaternion.setFromAxisAngle(Z_AXIS, roll));
  if (lean !== 0) out.multiply(leanQuaternion.setFromAxisAngle(X_AXIS, lean));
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
  noiseLimits?: Float64Array; // 仅装饰球使用，各展开进度的安全漂移长度在生成布局时算好
}

// 礼物的散开参数：GLB 礼物（components/Ornaments.tsx）和 Pink Velvet 的程序化礼盒（components/VelvetGifts.tsx）共用这一份。
// 放在 utils 里而不是某个组件里：两个组件互相 import 会成循环引用、还让 Ornaments.tsx 失去 Fast Refresh boundary
export const GIFT_SCATTER: ScatterOptions = { up: GIFT_SCATTER_UP, drift: 0 };

export interface ScatterPose {
  yaw: number; // 绕树轴的螺旋角（弧度），调用方乘在自身旋转外面
}

function scatterDelay(x: number, y: number, z: number): number {
  return hash01(x + 13.1, y + 7.7, z + 3.3) * DELAY_SPREAD;
}

// 规划和渲染共用同一条原始轨迹，否则布局留出的净空与实际运动不符。
function scatterTravel(x: number, y: number, z: number, up: number | undefined, out: [number, number, number]): void {
  const dist = EXPLODE_MIN + hash01(x, y, z) * (EXPLODE_MAX - EXPLODE_MIN);
  let dx = x;
  // 树底下方的装饰不往下飞：粒子穿到地面下面看不见，装饰是实体的，会看到半个球嵌在地面里（地面在树局部 y = -7）
  let dy = Math.max(up ?? 0.2 * y, 0);
  let dz = z;
  if (Math.hypot(dx, dz) < 1e-6) {
    const angle = 2 * Math.PI * hash01(y, z, x);
    dx = Math.cos(angle);
    dy = 0;
    dz = Math.sin(angle);
  }
  const len = Math.hypot(dx, dy, dz);
  out[0] = (dx / len) * dist;
  out[1] = (dy / len) * dist;
  out[2] = (dz / len) * dist;
}

// 把 base（树局部坐标）按展开程度 expansion、时刻 time 散开，位置写进 out
export function scatterPose(
  base: readonly [number, number, number],
  expansion: number,
  time: number,
  out: [number, number, number],
  options: ScatterOptions = {},
): ScatterPose {
  const [x, y, z] = base;
  const es = scatterProgress(expansion, scatterDelay(x, y, z));
  scatterTravel(x, y, z, options.up, out);
  const px = x + out[0] * es;
  const py = y + out[1] * es;
  const pz = z + out[2] * es;
  // ② 噪声漂移（幅度随散开程度放大）
  const nx = x * NOISE_SCALE;
  const ny = y * NOISE_SCALE + time * NOISE_FLOW;
  const nz = z * NOISE_SCALE;
  const noiseX = snoise(nx, ny, nz);
  const noiseY = snoise(nx + 31.7, ny + 31.7, nz + 31.7);
  const noiseZ = snoise(nx + 74.3, ny + 74.3, nz + 74.3);
  let amp = (options.drift ?? NOISE_BASE) + es * NOISE_GAIN;
  if (options.noiseLimits) {
    const limit = flightNoiseLimit(options.noiseLimits, expansion);
    const length = Math.hypot(noiseX, noiseY, noiseZ);
    if (length * amp > limit) amp = limit / length;
  }
  const qx = px + noiseX * amp;
  const qz = pz + noiseZ * amp;
  // ③ 螺旋
  const yaw = scatterYaw(y, es);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out[0] = qx * c - qz * s;
  out[1] = py + noiseY * amp;
  out[2] = qx * s + qz * c;
  return { yaw };
}
