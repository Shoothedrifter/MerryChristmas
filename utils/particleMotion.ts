import * as THREE from 'three';

// 完全炸开时粒子沿 explodeDir 移动的距离倍数
const EXPLODE_DISTANCE_SCALE = 3.0;

// 螺旋旋转的竖直轴
const UP = new THREE.Vector3(0, 1, 0);

/**
 * 计算粒子在给定展开程度下的位置：先沿 explodeDir 向外位移，再绕竖直轴螺旋旋转。
 * 结果写入 out 并返回 out——调用方每帧复用同一个 out，避免在渲染循环里反复分配 Vector3。
 */
export function computeParticleTarget(
  originalPos: THREE.Vector3,
  explodeDir: THREE.Vector3,
  expansion: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  out.copy(originalPos).addScaledVector(explodeDir, expansion * EXPLODE_DISTANCE_SCALE);

  if (expansion > 0.01) {
    // 越高的粒子转得越多，炸开时呈螺旋上升的感觉
    const angle = expansion * Math.PI * 2 * (originalPos.y * 0.1);
    out.applyAxisAngle(UP, angle);
  }

  return out;
}
