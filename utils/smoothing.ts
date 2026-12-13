import * as THREE from 'three';

// 展开程度的平滑速率（越大越跟手）：12 约等于原来 60fps 下每帧靠近 20% 的手感
export const EXPANSION_DAMPING = 12;

/**
 * 帧率无关的指数平滑：同样的经过时间，无论一帧是 1/60 秒还是 1/120 秒，结果都一致。
 */
export function dampExpansion(current: number, target: number, delta: number): number {
  return THREE.MathUtils.damp(current, target, EXPANSION_DAMPING, delta);
}
