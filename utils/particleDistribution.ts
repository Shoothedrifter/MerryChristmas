// 树的几何：16 层松枝从树干顶 (y = -2.5) 均匀排到 y = 6.3，层半径线性收窄，上下层的枝条用黄金角错开。
// 所有随机都走可注入的 random，传同一个种子就得到同一棵树。

export const TREE_HEIGHT = 14; // 树体 y 范围 [-7, 7]
export const TREE_BASE_RADIUS = 5.5; // 最底层枝梢半径
export const TIER_COUNT = 16;
export const TRUNK_TOP_Y = -2.5;
export const TREE_TOP_Y = 6.3; // 枝层最高点；粒子再加横向偏移后仍在 y <= 7 内
export const TIER_RADIUS_MARGIN = 0.3; // 顶部收窄后的最小层半径
export const NEEDLE_RADIUS = 0.45; // 枝条横向厚度（硬上限）
export const TREE_BOUNDS_RADIUS = TREE_BASE_RADIUS + TIER_RADIUS_MARGIN + NEEDLE_RADIUS; // 所有 branch 粒子的最大水平距离
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
export const BRANCH_RATIO = 0.8;
export const FILL_RATIO = 0.12;
export const TRUNK_RATIO = 0.08;

export type ParticleKind = 'branch' | 'fill' | 'trunk';

export interface TreeParticle {
  position: [number, number, number];
  alongBranch: number; // 0 = 树干侧，1 = 枝梢；非 branch 粒子为 0
  kind: ParticleKind;
}

export interface TierParams {
  y: number; // 层高度（未抖动）
  radius: number; // 层半径，枝梢最远处的轴心距离
  branchCount: number; // 这一层有几条枝
  azimuthOffset: number; // 这一层枝条方位角的整体偏移（黄金角错层）
}

export function getTierParams(tierIndex: number): TierParams {
  const p = tierIndex / (TIER_COUNT - 1); // 0 = 底，1 = 顶
  return {
    y: TRUNK_TOP_Y + (TREE_TOP_Y - TRUNK_TOP_Y) * p,
    radius: TREE_BASE_RADIUS * (1 - p) + TIER_RADIUS_MARGIN,
    branchCount: Math.round(3 + 7 * (1 - p)),
    azimuthOffset: tierIndex * GOLDEN_ANGLE,
  };
}

// 把（层, 枝, 用途）映射成 [0, 1) 的确定性伪随机数：同一条枝的几何参数全部由它决定，
// 这样粒子和装饰球落在同一条枝上，而且不消耗 random。
export function branchHash(tierIndex: number, branchIndex: number, salt: number): number {
  const s = Math.sin(tierIndex * 127.1 + branchIndex * 311.7 + salt * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

// 枝轴上 alongBranch 处的点（树局部坐标）。枝从树干轴心向外伸出，略微下垂。
export function sampleBranchPoint(tierIndex: number, branchIndex: number, alongBranch: number): [number, number, number] {
  const tier = getTierParams(tierIndex);
  const p = tierIndex / (TIER_COUNT - 1);
  const azimuth = (2 * Math.PI * branchIndex) / tier.branchCount + tier.azimuthOffset + (branchHash(tierIndex, branchIndex, 1) - 0.5) * 0.6;
  const reach = tier.radius * (0.75 + 0.25 * branchHash(tierIndex, branchIndex, 2)); // 水平伸达，上限是层半径
  // 下垂角：底部约 25°、顶部约 10°，再按枝抖动 ±5°
  const droop = ((10 + 15 * (1 - p)) * Math.PI) / 180 + ((branchHash(tierIndex, branchIndex, 3) - 0.5) * 10 * Math.PI) / 180;
  return [
    Math.cos(azimuth) * reach * alongBranch,
    tier.y - Math.tan(droop) * reach * alongBranch,
    Math.sin(azimuth) * reach * alongBranch,
  ];
}

// 圆锥内按体积均匀采样归一化高度（越往上截面越小，直接均匀采高度会让树顶过密）
function sampleConeHeight(random: () => number): number {
  return 1 - Math.cbrt(1 - random());
}

export function generateTreeParticles(count: number, random: () => number = Math.random): TreeParticle[] {
  const tiers = Array.from({ length: TIER_COUNT }, (_, i) => getTierParams(i));
  // branch 粒子按“枝数 × 层半径”加权抽层：底部枝多且长，自然比顶部密
  const weights = tiers.map((t) => t.branchCount * t.radius);
  const total = weights.reduce((a, b) => a + b, 0);
  const cumulative: number[] = [];
  let acc = 0;
  for (const w of weights) {
    acc += w / total;
    cumulative.push(acc);
  }
  cumulative[TIER_COUNT - 1] = 1;

  const particles: TreeParticle[] = [];
  for (let i = 0; i < count; i++) {
    const u = random();
    if (u < BRANCH_RATIO) {
      const r = random();
      let t = cumulative.findIndex((c) => r <= c);
      if (t < 0) t = TIER_COUNT - 1;
      const tier = tiers[t];
      const j = Math.min(tier.branchCount - 1, Math.floor(random() * tier.branchCount));
      const s = random();
      const axis = sampleBranchPoint(t, j, s);
      // 横向偏移：以枝轴为中心的球内，中部最粗、枝梢收窄；pow 让粒子偏向枝条表面，保持通透
      const needleR = NEEDLE_RADIUS * (0.3 + 0.7 * Math.sin(Math.PI * Math.pow(s, 0.7)));
      const dist = needleR * Math.pow(random(), 0.35);
      const theta = 2 * Math.PI * random();
      const cosPhi = 2 * random() - 1;
      const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
      const yJitter = (random() - 0.5) * 0.3;
      particles.push({
        position: [axis[0] + dist * sinPhi * Math.cos(theta), axis[1] + dist * cosPhi + yJitter, axis[2] + dist * sinPhi * Math.sin(theta)],
        alongBranch: s,
        kind: 'branch',
      });
    } else if (u < BRANCH_RATIO + FILL_RATIO) {
      // 填层间空隙的圆锥体积采样，半径收到 0.9 倍以免盖过枝条轮廓
      const h = sampleConeHeight(random);
      const r = (TREE_BASE_RADIUS + TIER_RADIUS_MARGIN) * (1 - h) * 0.9 * Math.sqrt(random());
      const theta = 2 * Math.PI * random();
      particles.push({ position: [r * Math.cos(theta), h * TREE_HEIGHT - TREE_HEIGHT / 2, r * Math.sin(theta)], alongBranch: 0, kind: 'fill' });
    } else {
      // 树干：上细下粗的圆柱
      const y = -7 + random() * (TRUNK_TOP_Y + 7);
      const rMax = 0.35 - (0.1 * (y + 7)) / (TRUNK_TOP_Y + 7);
      const r = rMax * Math.sqrt(random());
      const theta = 2 * Math.PI * random();
      particles.push({ position: [r * Math.cos(theta), y, r * Math.sin(theta)], alongBranch: 0, kind: 'trunk' });
    }
  }
  return particles;
}
