import { DELAY_SPREAD, SWIRL_PER_UNIT_Y } from './particleConstants';

type Point = readonly [number, number, number];
const SEGMENTS = 96;
// 实例矩阵上传到 GPU 时会转成 Float32。
const ROUNDING_MARGIN = 0.00001;

export function scatterProgress(expansion: number, delay: number): number {
  const e = Math.min(1, Math.max(0, (Math.max(0, expansion) - delay) / (1 - DELAY_SPREAD)));
  return e * e * (3 - 2 * e);
}

export function scatterYaw(y: number, progress: number): number {
  return progress * 2 * Math.PI * y * SWIRL_PER_UNIT_Y;
}

export interface BallFlight {
  // 每段四个数：包住无噪声飞行轨迹的球心和半径（含装饰球半径）。
  bounds: Float64Array;
  noiseLimits: Float64Array;
}

export function buildBallFlight(base: Point, travel: Point, delay: number, radius: number): BallFlight {
  const bounds = new Float64Array(SEGMENTS * 4);
  const length = Math.hypot(...travel);
  const turn = Math.abs(scatterYaw(base[1], 1));
  let start = 0;
  for (let k = 0; k < SEGMENTS; k++) {
    const end = scatterProgress((k + 1) / SEGMENTS, delay);
    const mid = (start + end) / 2;
    const x = base[0] + travel[0] * mid;
    const z = base[2] + travel[2] * mid;
    const angle = scatterYaw(base[1], mid);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const i = k * 4;
    bounds[i] = x * cos - z * sin;
    bounds[i + 1] = base[1] + travel[1] * mid;
    bounds[i + 2] = x * sin + z * cos;
    // 相对中点的位移 ≤ 平移距离 + 绕轴弧长。包围整个连续区间，含倒序复原。
    bounds[i + 3] = radius + (length + Math.hypot(x, z) * turn) * (end - start) / 2;
    start = end;
  }
  return { bounds, noiseLimits: new Float64Array(SEGMENTS + 1).fill(Number.MAX_VALUE) };
}

function segmentGap(a: BallFlight, b: BallFlight, i: number): number {
  const p = a.bounds;
  const q = b.bounds;
  const dx = p[i] - q[i];
  const dy = p[i + 1] - q[i + 1];
  const dz = p[i + 2] - q[i + 2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - p[i + 3] - q[i + 3] - ROUNDING_MARGIN;
}

export function hasFlightClearance(candidate: BallFlight, placed: BallFlight[], drift: number): boolean {
  return placed.every((other) => {
    for (let i = 0; i < candidate.bounds.length; i += 4) {
      if (segmentGap(candidate, other, i) < 2 * drift) return false;
    }
    return true;
  });
}

export function reserveBallFlight(candidate: BallFlight, placed: BallFlight[]): void {
  for (const other of placed) {
    for (let k = 0; k < SEGMENTS; k++) {
      const allowance = segmentGap(candidate, other, k * 4) / 2;
      // 同段两球各分一半净空。两个端点都取相邻段的较小值，插值连续且不会超出本段。
      for (const limits of [candidate.noiseLimits, other.noiseLimits]) {
        limits[k] = Math.min(limits[k], allowance);
        limits[k + 1] = Math.min(limits[k + 1], allowance);
      }
    }
  }
  placed.push(candidate);
}

export function flightNoiseLimit(limits: Float64Array, expansion: number): number {
  const phase = Math.max(0, Math.min(1, expansion)) * SEGMENTS;
  const k = Math.min(Math.floor(phase), SEGMENTS - 1);
  return limits[k] + (limits[k + 1] - limits[k]) * (phase - k);
}
