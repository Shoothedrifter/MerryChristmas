// 灯串：一串小灯泡贴着粒子云表面绕树螺旋。复用 TreePoints 的点精灵管线（buildTreePointAttributes → shader），
// 只是粒子位置不是松针而是沿螺旋线采样、调色板是单色。位置只依赖 seed，和树风格无关（圈数由风格给）
import { TIER_RADIUS_MARGIN, TREE_BASE_RADIUS, TREE_HEIGHT, TREE_TOP_Y, TRUNK_TOP_Y, type TreeParticle } from './particleDistribution';
import { createSeededRandom } from './seededRandom';
import type { ParticleStyle } from './treeStyles';

// 参数 t 沿树高的范围：0.12 避开树底礼物区，0.95 不超树尖
export const LIGHT_T_MIN = 0.12;
export const LIGHT_T_MAX = 0.95;
// 三轴各自的随机抖动半幅，让灯泡不是严格落在一条曲线上
export const LIGHT_JITTER = 0.25;
// 到树轴的距离占该高度粒子云半径的比例范围：贴表面、略微内缩
export const LIGHT_RADIUS_SCALE: readonly [number, number] = [0.85, 1.0];

// 粒子云在高度 y 的最远半径（树局部坐标）。枝区（TRUNK_TOP_Y 到 TREE_TOP_Y）= 枝层半径；树干区没有枝层，
// 落到 fill 粒子的圆锥公式。枝层公式只在区间内取值、区间外取 0 而不是 clamp——clamp 会让树干区拿到底层枝梢的 5.8，灯串在那里悬空
export function cloudRadius(y: number): number {
  const h = (y + TREE_HEIGHT / 2) / TREE_HEIGHT;
  const fillR = (TREE_BASE_RADIUS + TIER_RADIUS_MARGIN) * (1 - h) * 0.9;
  let branchR = 0;
  if (y >= TRUNK_TOP_Y && y <= TREE_TOP_Y) {
    const p = (y - TRUNK_TOP_Y) / (TREE_TOP_Y - TRUNK_TOP_Y);
    branchR = TREE_BASE_RADIUS * (1 - p) + TIER_RADIUS_MARGIN;
  }
  return Math.max(fillR, branchR);
}

// 沿螺旋线采样 count 个灯泡：t 均匀随机（不是等距——等距的灯串在抖动后反而显得机械），theta = 2π × turns × t。
// seed 为 undefined 用 Math.random；同一 seed 每次得到同一串
export function generateLightStringParticles(count: number, seed: number | undefined, turns: number): TreeParticle[] {
  const random = seed === undefined ? Math.random : createSeededRandom(seed);
  const out: TreeParticle[] = [];
  for (let i = 0; i < count; i++) {
    const t = LIGHT_T_MIN + (LIGHT_T_MAX - LIGHT_T_MIN) * random();
    const y = t * TREE_HEIGHT - TREE_HEIGHT / 2;
    const theta = 2 * Math.PI * turns * t;
    const r = cloudRadius(y) * (LIGHT_RADIUS_SCALE[0] + (LIGHT_RADIUS_SCALE[1] - LIGHT_RADIUS_SCALE[0]) * random());
    const jitter = () => (random() - 0.5) * 2 * LIGHT_JITTER;
    out.push({
      position: [Math.cos(theta) * r + jitter(), y + jitter(), Math.sin(theta) * r + jitter()],
      alongBranch: t,
      kind: 'branch',
    });
  }
  return out;
}

// Task 4 给 GlowStyle 加 lights 字段后，这里的参数类型改成 NonNullable<GlowStyle['lights']>
export interface LightStringSpec {
  color: string;
  brightness: readonly [number, number];
}

// 单色调色板：六个 key 全同一个色，pickPaletteKey 取哪个都一样，所以 sparkle / greenShare 全 0。
// trunk 亮度固定 1——灯串没有树干粒子，这个值不会被用到，填 1 只是让类型完整
export function lightStringPalette(lights: LightStringSpec): ParticleStyle {
  const c = lights.color;
  return {
    palette: { deepGreen: c, green: c, gold: c, warmWhite: c, trunk: c, fillGreen: c },
    sparkle: { from: 0, to: 0, goldShare: 0 },
    greenShare: 0,
    brightness: { min: lights.brightness[0], max: lights.brightness[1], trunk: 1 },
  };
}
