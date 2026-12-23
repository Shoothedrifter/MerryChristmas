import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CAMERA_FOV, SAFE_AREA, TREE_BOUNDS, boundsFitCanvas, computeFraming, computeViewOffset, relativeBounds, type Framing, type ViewBounds } from './framing';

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

describe('relativeBounds', () => {
  it('canvas 在原点：直接就是 target 的矩形', () => {
    expect(relativeBounds({ left: 36, top: 36, width: 1300, height: 928 }, { left: 0, top: 0, width: 2000, height: 1000 })).toEqual({ x: 36, y: 36, width: 1300, height: 928 });
  });
  it('canvas 不在原点（手机端 canvas = .stage）：减掉 canvas 的偏移，得到整块', () => {
    expect(relativeBounds({ left: 18, top: 18, width: 354, height: 557 }, { left: 18, top: 18, width: 354, height: 557 })).toEqual({ x: 0, y: 0, width: 354, height: 557 });
  });
});

describe('computeViewOffset', () => {
  const W = 2000;
  const H = 1000;
  const stage: ViewBounds = { x: 36, y: 36, width: 1300, height: 928 };
  it('没传 bounds → null', () => {
    expect(computeViewOffset(W, H, undefined)).toBeNull();
    expect(computeViewOffset(W, H, null)).toBeNull();
  });
  it('bounds 覆盖整个 canvas（四边差 < 0.5px）→ null', () => {
    expect(computeViewOffset(W, H, { x: 0, y: 0, width: W, height: H })).toBeNull();
    expect(computeViewOffset(W, H, { x: 0.2, y: -0.3, width: W - 0.4, height: H + 0.1 })).toBeNull();
  });
  it('舞台偏左：offsetX = W/2 − 舞台中心 x（正数，树往左挪），offsetY = H/2 − 舞台中心 y', () => {
    const cx = stage.x + stage.width / 2;
    const cy = stage.y + stage.height / 2;
    expect(computeViewOffset(W, H, stage)).toEqual({ fullWidth: W, fullHeight: H, offsetX: W / 2 - cx, offsetY: H / 2 - cy, width: W, height: H, zoom: stage.height / H });
  });
  it('不裁子窗口只平移：width / height 等于 fullWidth / fullHeight；zoom = 舞台高 / canvas 高，让每像素的视野和"舞台自己是一块 canvas"时一样', () => {
    const v = computeViewOffset(W, H, stage)!;
    expect(v.width).toBe(v.fullWidth);
    expect(v.height).toBe(v.fullHeight);
    expect(v.zoom).toBeCloseTo(928 / 1000, 12);
  });
});

describe('boundsFitCanvas', () => {
  const W = 2000;
  const H = 1000;
  it('没传 bounds（看树页 / 首页）→ true，照常构图', () => {
    expect(boundsFitCanvas(W, H, undefined)).toBe(true);
    expect(boundsFitCanvas(W, H, null)).toBe(true);
  });
  it('bounds 落在 canvas 内（整块、或舞台在 canvas 里）→ true', () => {
    expect(boundsFitCanvas(W, H, { x: 0, y: 0, width: W, height: H })).toBe(true);
    expect(boundsFitCanvas(W, H, { x: 36, y: 36, width: 1300, height: 928 })).toBe(true);
  });
  it('bounds 比 canvas 大（手机切预览：.stage 已变高、R3F 的 size 还没跟上）→ false，这种帧不能拿去构图', () => {
    // canvas 还是 354×557（旧尺寸），.stage 已经是 354×808
    expect(boundsFitCanvas(354, 557, { x: 0, y: 0, width: 354, height: 808 })).toBe(false);
    expect(boundsFitCanvas(W, H, { x: 0, y: 0, width: W + 1, height: H })).toBe(false);
  });
  it('bounds 从左 / 上偏出 canvas → false', () => {
    expect(boundsFitCanvas(W, H, { x: -20, y: 0, width: 100, height: 100 })).toBe(false);
    expect(boundsFitCanvas(W, H, { x: 0, y: -20, width: 100, height: 100 })).toBe(false);
  });
  it('半像素内的亚像素误差不算偏出', () => {
    expect(boundsFitCanvas(W, H, { x: -0.3, y: -0.3, width: W + 0.4, height: H + 0.1 })).toBe(true);
    expect(boundsFitCanvas(W, H, { x: -0.7, y: 0, width: 100, height: 100 })).toBe(false);
  });
});

describe('setViewOffset 后树的构图', () => {
  const W = 2000;
  const H = 1000;
  const stage: ViewBounds = { x: 36, y: 36, width: 1300, height: 928 };
  const stageAspect = stage.width / stage.height;
  // 全屏 canvas + offset 的相机（= 改后的编辑页）
  const f = computeFraming(stageAspect);
  const v = computeViewOffset(W, H, stage)!;
  const wide = new THREE.PerspectiveCamera(CAMERA_FOV, W / H, 0.1, 300);
  // zoom 让全屏 canvas 每像素的视野 = 舞台自己是一块 canvas 时的每像素视野；offset 再把舞台中心平移到视锥中心
  wide.zoom = v.zoom;
  wide.setViewOffset(v.fullWidth, v.fullHeight, v.offsetX, v.offsetY, v.width, v.height);
  wide.position.set(0, f.cameraY, f.distance);
  wide.lookAt(0, f.targetY, 0);
  wide.updateMatrixWorld();
  // 对照组：canvas 就是舞台那么大、没有 offset 的相机（= 改前的编辑页）
  const narrow = new THREE.PerspectiveCamera(CAMERA_FOV, stageAspect, 0.1, 300);
  narrow.position.set(0, f.cameraY, f.distance);
  narrow.lookAt(0, f.targetY, 0);
  narrow.updateMatrixWorld();
  const ndc = (cam: THREE.PerspectiveCamera, p: [number, number, number]) => new THREE.Vector3(...p).project(cam);
  // 全屏相机的 NDC → canvas 像素 → 换算成"在舞台里的占比"
  const inStage = (cam: THREE.PerspectiveCamera, p: [number, number, number]) => {
    const n = ndc(cam, p);
    const px = ((n.x + 1) / 2) * W;
    const py = ((1 - n.y) / 2) * H;
    return { x: (px - stage.x) / stage.width, y: (py - stage.y) / stage.height };
  };
  const inNarrow = (cam: THREE.PerspectiveCamera, p: [number, number, number]) => {
    const n = ndc(cam, p);
    return { x: (n.x + 1) / 2, y: (1 - n.y) / 2 };
  };
  it('target 投影到舞台正中', () => {
    const t = ndc(wide, [0, f.targetY, 0]);
    expect(((t.x + 1) / 2) * W).toBeCloseTo(stage.x + stage.width / 2, 6);
    expect(((1 - t.y) / 2) * H).toBeCloseTo(stage.y + stage.height / 2, 6);
  });
  it.each<[string, [number, number, number]]>([
    ['树顶星', [0, TREE_BOUNDS.maxY, 0]],
    ['树底', [0, TREE_BOUNDS.minY, 0]],
    ['右缘', [TREE_BOUNDS.radius, 0, 0]],
    ['左缘', [-TREE_BOUNDS.radius, 0, 0]],
  ])('%s 在舞台里的位置和改前（canvas = 舞台、无 offset）一致', (_name, p) => {
    expect(inStage(wide, p).x).toBeCloseTo(inNarrow(narrow, p).x, 6);
    expect(inStage(wide, p).y).toBeCloseTo(inNarrow(narrow, p).y, 6);
  });
  it('树顶星在标题安全区之下、树底在 footer 安全区之上（和 computeFraming 的承诺一样）', () => {
    expect(inStage(wide, [0, TREE_BOUNDS.maxY, 0]).y).toBeGreaterThanOrEqual(SAFE_AREA.top - 1e-9);
    expect(inStage(wide, [0, TREE_BOUNDS.minY, 0]).y).toBeLessThanOrEqual(1 - SAFE_AREA.bottom + 1e-9);
  });
});
