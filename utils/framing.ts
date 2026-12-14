// 相机构图：按视口宽高比算出相机距离和高度，让整棵树（含树顶星）落在标题和 footer 之间的安全带里。

// 树（含树顶星）在世界坐标里的包围盒：y 范围和水平半径
export const TREE_BOUNDS: Readonly<{ minY: number; maxY: number; radius: number }> = { minY: -9, maxY: 7.2, radius: 6.5 };
// 屏幕安全区：顶部留给标题、底部留给 footer、左右各留一点边距（都是 0–1 的占比）
export const SAFE_AREA: Readonly<{ top: number; bottom: number; side: number }> = { top: 0.14, bottom: 0.08, side: 0.06 };
export const CAMERA_FOV = 35; // 垂直视野（度）
export const FRAMING_MARGIN = 1.05; // 额外退后 5%，避免树贴着安全区边缘

export interface Framing {
  distance: number; // 相机到树心的水平距离
  targetY: number; // 相机看向的高度
  cameraY: number; // 相机自身的高度
}

// 距离取"垂直视野装得下"和"水平视野装得下"两者的较大值，再乘 margin。
// 相机平视（targetY = cameraY），但整体抬到安全带的中心，而不是包围盒中心——
// 因为安全区上 14% / 下 8% 不对称，按包围盒中心摆会让树顶星顶进标题区。
export function computeFraming(
  aspect: number,
  fovYDeg: number = CAMERA_FOV,
  bounds: typeof TREE_BOUNDS = TREE_BOUNDS,
  safe: typeof SAFE_AREA = SAFE_AREA,
): Framing {
  // NaN ≤ 0 为 false，不拦的话会悄悄算出 NaN 距离、整个场景消失（容器 0×0 时 width/height 就是 NaN）
  if (!(aspect > 0)) throw new RangeError('aspect 必须为正');
  const height = bounds.maxY - bounds.minY;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  const tanHalf = Math.tan((fovYDeg * Math.PI) / 360);
  const distanceV = height / (1 - safe.top - safe.bottom) / 2 / tanHalf;
  const distanceH = (2 * bounds.radius / (1 - 2 * safe.side)) / 2 / (tanHalf * aspect);
  const distance = Math.max(distanceV, distanceH) * FRAMING_MARGIN;
  const targetY = centerY + (safe.top - safe.bottom) * distance * tanHalf;
  return { distance, targetY, cameraY: targetY };
}
