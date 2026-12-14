import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CAMERA_FOV, SAFE_AREA, TREE_BOUNDS, computeFraming, type Framing } from './framing';

// 按给定 Framing 摆好相机，把世界坐标点投到屏幕占比（x、y 都是 0–1，y 从顶部算）
function toScreen(f: Framing, aspect: number, point: [number, number, number]) {
  const cam = new THREE.PerspectiveCamera(CAMERA_FOV, aspect, 0.1, 300);
  cam.position.set(0, f.cameraY, f.distance);
  cam.lookAt(0, f.targetY, 0);
  cam.updateMatrixWorld();
  const v = new THREE.Vector3(...point).project(cam);
  return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
}
const ASPECTS = [1.6, 1.0, 0.5625, 2.333];

describe('computeFraming', () => {
  it('16:9（aspect 1.6）距离约 34.6', () => expect(computeFraming(1.6).distance).toBeCloseTo(34.58, 1));
  it('9:16（aspect 0.5625）距离约 43.7，比 16:9 远', () => {
    expect(computeFraming(0.5625).distance).toBeCloseTo(43.72, 1);
    expect(computeFraming(0.5625).distance).toBeGreaterThan(computeFraming(1.6).distance);
  });
  it('1:1 和 21:9 都由垂直视野决定，距离与 16:9 相同', () => {
    expect(computeFraming(1).distance).toBeCloseTo(computeFraming(1.6).distance, 10);
    expect(computeFraming(2.333).distance).toBeCloseTo(computeFraming(1.6).distance, 10);
  });
  it('aspect 很大由垂直决定、很小由水平决定', () => {
    expect(computeFraming(10).distance).toBeCloseTo(computeFraming(1.6).distance, 10);
    expect(computeFraming(0.1).distance).toBeGreaterThan(computeFraming(0.5625).distance);
  });
  it('targetY = cameraY（平视），并因安全区上下不对称而略高于包围盒中心', () => {
    const f = computeFraming(1.6);
    expect(f.targetY).toBe(f.cameraY);
    expect(f.cameraY).toBeCloseTo(-0.246, 2);
    expect(f.cameraY).toBeGreaterThan((TREE_BOUNDS.minY + TREE_BOUNDS.maxY) / 2);
  });
  it.each(ASPECTS)('aspect %s：树顶星顶部在标题安全区之下（屏幕 y ≥ 14%）', (aspect) => {
    expect(toScreen(computeFraming(aspect), aspect, [0, TREE_BOUNDS.maxY, 0]).y).toBeGreaterThanOrEqual(SAFE_AREA.top - 1e-9);
  });
  it.each(ASPECTS)('aspect %s：树底在 footer 安全区之上（屏幕 y ≤ 92%）', (aspect) => {
    expect(toScreen(computeFraming(aspect), aspect, [0, TREE_BOUNDS.minY, 0]).y).toBeLessThanOrEqual(1 - SAFE_AREA.bottom + 1e-9);
  });
  it.each(ASPECTS)('aspect %s：左右两侧各留 ≥ 6%', (aspect) => {
    const f = computeFraming(aspect);
    expect(toScreen(f, aspect, [TREE_BOUNDS.radius, 0, 0]).x).toBeLessThanOrEqual(1 - SAFE_AREA.side + 1e-9);
    expect(toScreen(f, aspect, [-TREE_BOUNDS.radius, 0, 0]).x).toBeGreaterThanOrEqual(SAFE_AREA.side - 1e-9);
  });
  it('aspect 不是正数时抛 RangeError', () => {
    expect(() => computeFraming(0)).toThrow(RangeError);
    expect(() => computeFraming(-1)).toThrow(RangeError);
  });
  it('aspect 为 NaN 时抛 RangeError，而不是悄悄算出 NaN 距离', () => {
    expect(() => computeFraming(Number.NaN)).toThrow(RangeError);
  });
  it('确定性', () => expect(computeFraming(1.6)).toEqual(computeFraming(1.6)));
});
