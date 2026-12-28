// 金色螺旋光带：几条光带沿圆锥面从树底绕到树顶，每条由一串"头 + 拖尾"的点组成。
// 这里的纯函数只负责方程和静态 attribute；位置随时间的流动在 shader 里算。
import { TREE_BASE_RADIUS, TREE_HEIGHT } from './particleDistribution';

export const SPIRAL_RADIUS = TREE_BASE_RADIUS + 0.6; // 6.1，略在枝梢外
export const SPIRAL_DELTA = 0.4; // 树顶处的半径，避免所有点收束到轴心
export const SPIRAL_TURNS = 5;
export const SPIRAL_ANGULAR_SPEED = 0.15; // rad/s，整条光带缓慢自转
export const SPIRAL_SPEED = 0.04; // 头部沿螺旋上升的速度（1/s），约 25 秒从底到顶
export const SPIRAL_COUNT = 2;
export const SPIRAL_PHASES: readonly number[] = [0, Math.PI];
export const HEAD_COUNT = 400; // 每条光带的"头"的数量（每颗头带一节拖尾）
export const TRAIL_LENGTH = 12; // 每颗头后面挂几个拖尾点
export const TRAIL_SPAN = 0.035; // 拖尾在 t 上的总长度
export const SPIRAL_HEAD_SIZE = 9; // 头部粒径（像素基准）
export const SPIRAL_POINT_COUNT = SPIRAL_COUNT * HEAD_COUNT * TRAIL_LENGTH; // 9600
// 光带的颜色在 treeStyles.ts 的 GlowStyle.spiral（渲染层 SpiralLights 接 prop），这里不再放常量

// 螺旋上参数 t ∈ [0, 1] 处的点（树局部坐标），不含 time。phase 是这条光带的起始方位角。
export function spiralPoint(t: number, phase: number, out?: [number, number, number]): [number, number, number] {
  const y = t * TREE_HEIGHT - TREE_HEIGHT / 2;
  const r = SPIRAL_RADIUS * (1 - t) + SPIRAL_DELTA;
  const theta = 2 * Math.PI * SPIRAL_TURNS * t + phase;
  const p = out ?? [0, 0, 0];
  p[0] = r * Math.cos(theta);
  p[1] = y;
  p[2] = r * Math.sin(theta);
  return p;
}

export interface SpiralLightAttributes {
  position: Float32Array; // 全 0：位置由 aT0 / aTrail / aSpiral 在 shader 里算
  aT0: Float32Array; // 每颗头的初始 progress，均匀随机
  aTrail: Float32Array; // 0 = 头，…，(TRAIL_LENGTH − 1) / TRAIL_LENGTH = 尾
  aSpiral: Float32Array; // 第几条光带（索引 SPIRAL_PHASES）
}

export function buildSpiralLightAttributes(random: () => number = Math.random): SpiralLightAttributes {
  const n = SPIRAL_POINT_COUNT;
  const position = new Float32Array(n * 3);
  const aT0 = new Float32Array(n);
  const aTrail = new Float32Array(n);
  const aSpiral = new Float32Array(n);
  let i = 0;
  for (let spiral = 0; spiral < SPIRAL_COUNT; spiral++) {
    for (let head = 0; head < HEAD_COUNT; head++) {
      const t0 = random();
      for (let trail = 0; trail < TRAIL_LENGTH; trail++) {
        aT0[i] = t0;
        aTrail[i] = trail / TRAIL_LENGTH;
        aSpiral[i] = spiral;
        i++;
      }
    }
  }
  return { position, aT0, aTrail, aSpiral };
}
