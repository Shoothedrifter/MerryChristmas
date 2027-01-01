// Pink Velvet 的光效点集：光带 / 灯 / 地面碎光 / 星芒 / 顶星晕盘，按原型 docs/Pink_Velvet_Handoff/targets/Pink_Velvet.html L207–217、L282–292 的公式逐条转录。
// 为什么单独一层：原型所有点精灵走同一个 additive program，项目的另外三个风格各有自己的管线（SpiralLights / 灯串 TreePoints）；
// 这里的点集只给 components/VelvetPoints.tsx 用，纯函数、不碰任何现有渲染组件、不消耗 Scene 给 Ornaments 的那条 random。
// 坐标：原型在 html 空间摆光效（粒子先 remap 到 html 再摆装饰，见 utils/treeShape.ts 的说明），html → 项目坐标 = local(p) = [11x, −7 + 11(y + .685), 11z]，
// 得到的就是 remap 之后的项目坐标（树 group 局部坐标，group 再整体下移 2）——光效的点直接用这个，不再 remapTreePoint。
// 颜色：原型直接输出 sRGB 0–1、不做 tone mapping；项目的后期链是 SelectiveBloom + ACES，shader 里相加要在线性空间，所以这里把 sRGB 转成线性
//（手写 sRGB EOTF，和 THREE.Color.setRGB(…, SRGBColorSpace) 一致；纯函数层不 import three）。
import { EXPLODE_MAX, EXPLODE_MIN, PARTICLE_COUNT } from './particleConstants';
import { generateTreeParticles, type TreeParticle } from './particleDistribution';
import { createSeededRandom } from './seededRandom';
import { VELVET_TREE_SHAPE, remapTreePoint, type TreeShape } from './treeShape';
import type { VelvetGlowStyle } from './treeStyles';
// 顶星晕盘在 velvetStarGeometry.ts（和顶星几何放一起）；它反过来 import 这里的 srgbToLinear / velvetLocal——两边都只在函数体里用，循环引用安全
import { velvetStarHaloPoints } from './velvetStarGeometry';

/** 1 灯 / 地面碎光（盘 + 高斯晕），2 星芒（盘 + 十字），3 背景星尘（盘 + 高斯晕，本阶段不生成、StarDust.tsx 照旧），4 光带（盘 + 高斯晕 + 慢自转），
 *  5 顶星晕盘（只有盘；不随树转、不散开、不乘视深渐暗——原型的 topper） */
export type VelvetPointKind = 1 | 2 | 3 | 4 | 5;

export interface VelvetPoint {
  /** 项目坐标（树 group 局部）= velvetLocal(html) */
  position: [number, number, number];
  /** 线性 rgb */
  color: [number, number, number];
  /** 原型的 r：html 单位的"半径"，shader 换算成像素 */
  size: number;
  kind: VelvetPointKind;
  /** 0–1：原型的 rand 相位——flicker 的频率和相位都从它来（.85 + .19·sin(t·(1.1 + 2·φ) + φ·79)），散开时也按它错开延迟 */
  phase: number;
  /** 散开位移向量（单位方向 × 5–15），算法和 TreePoints 的 aExplodeDir 一致，光效和树身粒子一起飞、一起回 */
  explodeDir: [number, number, number];
}

/** 五组点的开关（= VelvetGlowStyle 的五个 boolean，intensity 不在这里） */
export type VelvetEffectGroups = Pick<VelvetGlowStyle, 'ribbon' | 'flares' | 'groundGlow' | 'lightHalo' | 'starHalo'>;

type RGB = readonly [number, number, number];
const TAU = Math.PI * 2;
const mul = (c: RGB, m: number): RGB => [c[0] * m, c[1] * m, c[2] * m];

/** 原型 local()：html → 项目坐标（树 group 局部）。地平线 y .685 → −7（group 下移 2 后正好落在 y −9 的地板上） */
export function velvetLocal(p: RGB): [number, number, number] {
  return [11 * p[0], -7 + 11 * (p[1] + 0.685), 11 * p[2]];
}

/** sRGB → 线性（IEC 61966-2-1）：≤ .04045 线性段，否则 ((c + .055) / 1.055)^2.4。线性化只会让值变小或相等（0 / 1 除外） */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
const toLinear = (c: RGB): [number, number, number] => [srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2])];

// 一个点固定消耗 3 个随机数：相位、散开方位角（只在轴心上的点用到，但照样消耗——这样每种子的消耗次数和位置无关）、散开距离 5–15。
// 散开方向和 buildTreePointAttributes 同一算法：[x, .2y, z] 归一化 × 距离，正好在轴心的粒子随便给个水平方向
function pushLocal(out: VelvetPoint[], position: [number, number, number], srgb: RGB, size: number, kind: VelvetPointKind, random: () => number): void {
  const phase = random();
  const angle = random() * TAU;
  const dist = EXPLODE_MIN + random() * (EXPLODE_MAX - EXPLODE_MIN);
  let dx = position[0];
  let dy = 0.2 * position[1];
  let dz = position[2];
  if (Math.hypot(dx, dz) < 1e-6) {
    dx = Math.cos(angle);
    dy = 0;
    dz = Math.sin(angle);
  }
  const len = Math.hypot(dx, dy, dz);
  out.push({ position, color: toLinear(srgb), size, kind, phase, explodeDir: [(dx / len) * dist, (dy / len) * dist, (dz / len) * dist] });
}

// 原型公式给的是 html 坐标：先 local() 再推入
function push(out: VelvetPoint[], html: RGB, srgb: RGB, size: number, kind: VelvetPointKind, random: () => number): void {
  pushLocal(out, velvetLocal(html), srgb, size, kind, random);
}

/** 光带（原型 L207–213）：两条各 2300 的 5 圈螺旋（相位差 π），每个位置一个主体；每 4 个加一个粉晕、每 2 个加一个冰蓝碎光。共 8050 个 kind 4 */
export function generateVelvetRibbon(random: () => number): VelvetPoint[] {
  const out: VelvetPoint[] = [];
  for (let i = 0; i < 4600; i++) {
    const u = (i % 2300) / 2300;
    const a = u * TAU * 5 + (i >= 2300 ? Math.PI : 0) + 0.3;
    const r = 0.032 + 0.56 * u;
    const p: RGB = [r * Math.sin(a), 0.558 - 1.167 * u, r * Math.cos(a)];
    // 沿带宽窄起伏：朝向 cos(a − 1.3) 决定这一段亮不亮
    const f = 0.61 + 0.3 * Math.cos(a - 1.3);
    push(out, p, mul([1, 0.62, 0.8], (0.44 + random() * 0.92) * f), 0.002 + random() * 0.0035, 4, random);
    if (i % 4 === 0) push(out, p, mul([1, 0.39, 0.58], f * 0.22), 0.037, 4, random);
    if (i % 2 === 0) {
      const q: RGB = [p[0] + (random() - 0.5) * 0.027, p[1] + (random() - 0.5) * 0.027, p[2] + (random() - 0.5) * 0.027];
      push(out, q, mul([0.81, 0.91, 1], 0.16 + random() * 0.68), 0.001 + random() * 0.003, 4, random);
    }
  }
  return out;
}

/** 灯（原型 L214–217）：360 个等距 7 圈螺旋，每个一粒亮核 + 一粒暗晕。共 720 个 kind 1 */
export function generateVelvetLights(random: () => number): VelvetPoint[] {
  const out: VelvetPoint[] = [];
  for (let i = 0; i < 360; i++) {
    const u = i / 360;
    const a = u * 7 * TAU;
    const r = 0.03 + 0.48 * u;
    const p: RGB = [r * Math.sin(a), 0.524 - 1.08 * u + 0.012 * Math.sin(5 * a), r * Math.cos(a)];
    push(out, p, [0.82, 0.92, 1], 0.005, 1, random);
    push(out, p, [0.094, 0.14, 0.21], 0.03, 1, random);
  }
  return out;
}

/** 地面碎光（原型 L283–286）：960 个粉色小点铺在礼盒周围半径 .64（html）的圆里、贴着地平线。共 960 个 kind 1 */
export function generateVelvetGroundGlow(random: () => number): VelvetPoint[] {
  const out: VelvetPoint[] = [];
  for (let i = 0; i < 960; i++) {
    const a = random() * TAU;
    const r = random() * 0.64;
    push(out, [r * Math.sin(a), -0.688 + random() * 0.01, r * Math.cos(a)], mul([1, 0.67, 0.79], random() ** 3 * 0.7), 0.001 + random() * 0.003, 1, random);
  }
  return out;
}

// 树身 spark 星芒的两个色 = 原型 L200 的 tint.gold / tint.warmWhite（= PINK_VELVET.particles.palette 的 gold / warmWhite，六成雾粉四成粉白），乘 .85
const SPARK_GOLD: RGB = [0xf9 / 255, 0xac / 255, 0xc9 / 255];
const SPARK_WARM: RGB = [1, 0xf5 / 255, 0xf8 / 255];

/** 星芒（原型 L287–292 + L201）：162 组 u = √rand 的暖白十字（核心 + 大晕，每第 0/4/8… 组亮度 ×.44）；
 *  给了 treeParticles 再加树身 spark 位置的十字——按原型的概率（枝条粒子、rand < .09 + .30·alongBranch 的 spark 里 3.2% 出星芒）独立抽一份，
 *  位置经 remapTreePoint(…, remap) 到 remap 后的空间（不给 remap 就留在默认粒子空间）。共 324 + spark 数 个 kind 2 */
export function generateVelvetFlares(random: () => number, treeParticles?: readonly TreeParticle[], remap?: TreeShape): VelvetPoint[] {
  const out: VelvetPoint[] = [];
  for (let i = 0; i < 162; i++) {
    const u = Math.sqrt(random());
    const a = random() * TAU;
    const r = u * (0.3 + 0.228 * random());
    const p: RGB = [r * Math.sin(a), 0.527 - u * 0.993, r * Math.cos(a)];
    const l = i % 4 ? 1 : 0.44;
    push(out, p, mul([1, 0.8, 0.63], l), 0.007, 2, random);
    push(out, p, mul([0.5, 0.27, 0.34], l), 0.048 + random() * 0.047, 2, random);
  }
  if (!treeParticles) return out;
  // 每个粒子固定抽 4 次（是不是 spark / 出不出星芒 / 哪个色 / 多大），只对枝条粒子生效——消耗次数和粒子种类的随机划分无关
  for (const particle of treeParticles) {
    const sparkRoll = random();
    const flareRoll = random();
    const tintRoll = random();
    const sizeRoll = random();
    if (particle.kind !== 'branch') continue;
    if (sparkRoll >= 0.09 + 0.3 * particle.alongBranch || flareRoll >= 0.032) continue;
    // 粒子坐标已经是项目空间（remapTreePoint 之后），不能再 local()
    pushLocal(out, remapTreePoint(particle.position, remap), mul(tintRoll < 0.61 ? SPARK_GOLD : SPARK_WARM, 0.85), 0.012 + sizeRoll * 0.021, 2, random);
  }
  return out;
}

// 每条流一个常数（互不相同的 32 位散列常数），和 seed 异或后播种：同一棵树每次打开光效一样，换 seed 全换；四组互不推进对方的流
const STREAM = { ribbon: 0x9e3779b9, lights: 0x85ebca6b, ground: 0xc2b2ae35, flares: 0x27d4eb2f, tree: 0x165667b1 } as const;
const ALL_ON: VelvetEffectGroups = { ribbon: true, flares: true, groundGlow: true, lightHalo: true, starHalo: true };
const stream = (seed: number, key: number) => createSeededRandom((seed ^ key) >>> 0);

/** 一棵树的全部光效点（顺序：光带 → 灯 → 地面碎光 → 星芒 → 顶星晕盘），各组独立 seed 流、同 seed 可重现；groups 按开关裁掉组，默认全开。
 *  树身 spark 星芒要一份粒子分布来抽样：这里单独一条流生成 PARTICLE_COUNT 个粒子——和 TreePoints 那份同分布、不同序列（TreePoints 的粒子在它自己的 useMemo 里，拿不出来）。
 *  顶星晕盘是固定两点、不消耗随机数，放最后 */
export function generateVelvetPoints(seed: number, groups: VelvetEffectGroups = ALL_ON): VelvetPoint[] {
  const out: VelvetPoint[] = [];
  const add = (pts: VelvetPoint[]) => { for (const p of pts) out.push(p); };
  if (groups.ribbon) add(generateVelvetRibbon(stream(seed, STREAM.ribbon)));
  if (groups.lightHalo) add(generateVelvetLights(stream(seed, STREAM.lights)));
  if (groups.groundGlow) add(generateVelvetGroundGlow(stream(seed, STREAM.ground)));
  if (groups.flares) {
    const particles = generateTreeParticles(PARTICLE_COUNT, stream(seed, STREAM.tree));
    add(generateVelvetFlares(stream(seed, STREAM.flares), particles, VELVET_TREE_SHAPE));
  }
  if (groups.starHalo) add(velvetStarHaloPoints());
  return out;
}
